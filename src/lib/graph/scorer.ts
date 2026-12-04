// Deterministic Epistemic Scorer (Tahap 4) — 100% code, 0 LLM calls.
// Spec: docs/02-scorer-collapse-spec.md §2 (decision table), §3 (confidence),
// §6.3 (Brier p_sup mapping). Frozen v1.0 thresholds in types.ts SCORER_V1.

import { SCORER_V1, type ScorerParams } from "./types";
import type { ScorerInput, ScorerOutput, VerdictStatus } from "./types";

/** Recency decay for one cluster root: half-life 5y, floor 0.50.
 *  Unknown published_at -> conservative 0.75. */
export function recencyFactor(
  publishedAt: string | null,
  referenceDate: Date = new Date(),
): number {
  if (!publishedAt) return SCORER_V1.recencyUnknownPenalty;
  const pub = new Date(publishedAt).getTime();
  if (Number.isNaN(pub)) return SCORER_V1.recencyUnknownPenalty;
  const deltaYears = Math.max(
    0,
    (referenceDate.getTime() - pub) / (365.25 * 24 * 3600 * 1000),
  );
  return Math.max(
    SCORER_V1.recencyFloor,
    Math.pow(2, -deltaYears / SCORER_V1.recencyHalfLifeYears),
  );
}

/** Saturated independence score S_EIS = min(1, ln(1+EIS)/ln 6). */
export function independenceScore(eis: number): number {
  return Math.min(1, Math.log(1 + eis) / Math.log(6));
}

/**
 * Decide the verdict status (first-match-wins, priorities 1-5) and compute
 * the closed-form confidence. The Arbiter may not override either.
 * @param params calibratable thresholds; defaults to the frozen v1.0
 *   values. The calibration grid search passes grid values; production
 *   passes SCORER_V1_CAL (see run-assertion / run-claim defaults).
 */
export function scoreAssertion(
  input: ScorerInput,
  params: ScorerParams = SCORER_V1,
): ScorerOutput {
  const reasons: string[] = [];
  const capped = input.eis < 2 || input.stageFailed;

  // Priority 1 — Non-checkable Opinion.
  if (input.isSubjective) {
    return {
      status: "Non-checkable Opinion",
      confidence: null,
      pSup: 0,
      capped: false,
      reasons: ["Asersi subjektif / advertising puffery (Tahap 1)."],
    };
  }

  // Priority 2 — Unverifiable.
  if (
    input.eis === 0 ||
    input.nFetched === 0 ||
    (input.requiresPrivateData && input.eis === 0)
  ) {
    if (input.eis === 0) reasons.push("Tidak ada bukti relevan ter-grounding (EIS = 0).");
    if (input.nFetched === 0) reasons.push("Semua sumber gagal di-fetch (SOURCE_UNFETCHABLE).");
    if (input.requiresPrivateData) reasons.push("Klaim membutuhkan data privat.");
    return {
      status: "Unverifiable",
      confidence: 0,
      pSup: 0,
      capped,
      reasons,
    };
  }

  // Priority 3 — Contradicted: >= 1 grounded primary counter-cluster AND W_con > W_sup.
  if (input.eisPrimaryCon >= 1 && input.wCon > input.wSup) {
    const confidence = computeConfidence(input, "Contradicted");
    return {
      status: "Contradicted",
      confidence,
      pSup: 1 - confidence,
      capped,
      reasons: [
        "Bukti kontra primer ter-grounding dominan (W_con > W_sup).",
        ...(capped ? ["Degradation Cap 0.45 aktif (EIS < 2 atau tahap gagal)."] : []),
      ],
    };
  }

  // Priority 4 — Substantiated: all 5 conditions at once.
  const vgrOk = input.vgr >= params.vgrThreshold;
  const contradictionOk =
    input.wCon < params.contradictionRatio * input.wSup;
  const substantiated =
    !input.stageFailed &&
    input.eisSup >= 2 &&
    input.eisPrimary >= 1 &&
    vgrOk &&
    contradictionOk;

  if (substantiated) {
    const confidence = computeConfidence(input, "Substantiated");
    return {
      status: "Substantiated",
      confidence,
      pSup: confidence,
      capped: false,
      reasons: [
        `EIS_sup=${input.eisSup} >= 2, primer >= 1, VGR=${input.vgr.toFixed(2)} >= ${params.vgrThreshold}, W_con < ${params.contradictionRatio}·W_sup.`,
      ],
    };
  }

  // Priority 5 — Unsupported (everything else with grounded evidence).
  if (!vgrOk) reasons.push(`VGR=${input.vgr.toFixed(2)} < ${params.vgrThreshold}.`);
  if (input.eisSup < 2) reasons.push(`EIS_sup=${input.eisSup} < 2 (echo-chamber runtuh / bukti tipis).`);
  if (input.eisPrimary < 1) reasons.push("Tidak ada sumber primer pendukung.");
  if (!contradictionOk) reasons.push("Bukti kontra melebihi ambang toleransi.");
  if (input.stageFailed) reasons.push("Tahap pipeline gagal (COMPLETED_DEGRADED).");
  const confidence = computeConfidence(input, "Unsupported");
  return {
    status: "Unsupported",
    confidence,
    pSup: 0.5 * confidence,
    capped,
    reasons,
  };
}

/** Closed-form confidence (spec §3.1). */
export function computeConfidence(
  input: ScorerInput,
  status: VerdictStatus,
): number {
  const sEis = independenceScore(input.eis);
  const totalW = input.wSup + input.wCon;
  let rConflict = 0;
  if (totalW > 0) {
    rConflict =
      status === "Contradicted"
        ? input.wSup / totalW
        : input.wCon / totalW;
  }
  const pCon = SCORER_V1.contradictionPenalty * rConflict;
  const fRec =
    input.eis === 0 ? 0 : 0.85 + 0.15 * input.meanRecency;
  const raw =
    (SCORER_V1.confidenceWeights.eis * sEis +
      SCORER_V1.confidenceWeights.psr * input.psr +
      SCORER_V1.confidenceWeights.vgr * input.vgr) *
    (1 - pCon) *
    fRec;
  const clamped = Math.min(1, Math.max(0, raw));
  if (input.eis < 2 || input.stageFailed) {
    return Math.min(clamped, SCORER_V1.degradationCap);
  }
  return clamped;
}

/** Brier score (spec §6.3): mean squared error of p_sup vs Substantiated indicator. */
export function brierScore(
  items: { pSup: number; labelIsSubstantiated: boolean }[],
): number {
  if (items.length === 0) return 0;
  const sum = items.reduce(
    (acc, it) => acc + Math.pow(it.pSup - (it.labelIsSubstantiated ? 1 : 0), 2),
    0,
  );
  return sum / items.length;
}
