// Tahap 3 — Skeptic (adversarial, lintas-keluarga non-Gemini).
// Spec: docs/03-gates.md §3.2 (B1 = Nemotron), docs/02 §1.2 (W_con dari
// klaster kontra ter-grounding) + §2 Prioritas 3 (Contradicted).
// Flow: ringkasan bukti Tahap 2b -> Skeptic.attack (counter-queries +
// weakest node + verdict lean) -> counter-queries dijalankan lewat
// Researcher yang sama (Tahap 2) -> sumber baru di-dedupe terhadap sumber
// lama (canonical URL) -> kutipan di-grounding Verbatim Guard yang sama ->
// merge -> collapse ulang -> scorer ulang (ambang v1.0 tidak berubah).
// Kegagalan Skeptic (429/timeout, retry 1x) menandai stageFailed = true
// sehingga Degradation Cap 0.45 berlaku (spec 02 §3.2 Skenario 4:
// COMPLETED_DEGRADED — status Substantiated dilarang mutlak).

import { canonicalizeUrl } from "../graph/normalize";
import type {
  EvidenceSource,
  GroundedQuote,
  ScorerParams,
} from "../graph/types";
import type {
  SearchProvider,
  SkepticAttack,
  SkepticProvider,
} from "../providers/types";
import type { AtomicAssertion } from "./decomposer";
import { researchAssertion } from "./researcher";
import {
  groundAllSources,
  scoreGroundedEvidence,
  type AssertionRunResult,
} from "./run-assertion";

const SKEPTIC_RETRY_DELAY_MS = 30_000;

export interface SkepticStageResult {
  attack: SkepticAttack | null;
  /** True when the Skeptic call failed even after one retry. */
  skepticFailed: boolean;
  /** New sources the Skeptic's counter-queries brought in (post-dedupe). */
  counterSources: EvidenceSource[];
  counterGroundedQuotes: number;
  counterBlockedQuotes: number;
  /** The assertion result re-scored over merged (base + counter) evidence. */
  merged: AssertionRunResult;
}

/** Deterministic evidence summary given to the Skeptic (no raw markdown). */
export function buildEvidenceSummary(base: AssertionRunResult): string {
  const lines: string[] = [
    `Verdict so far: ${base.score?.status ?? "unknown"} (confidence ${base.score?.confidence ?? "null"})`,
    `Effective Independent Sources: ${base.eis} (raw ${base.rawSourceCount}), VGR ${base.vgr.toFixed(2)}`,
  ];
  for (const s of base.sources) {
    const grounded = (base.groundedBySource[s.id] ?? []).filter(
      (q) => q.status !== "BLOCKED_HALLUCINATED",
    );
    if (grounded.length === 0) continue;
    lines.push(`- [${s.sourceClass}] ${s.url}`);
    for (const q of grounded.slice(0, 3)) {
      lines.push(`  "${q.text}" (${q.polarity})`);
    }
  }
  return lines.join("\n");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run the Skeptic attack for one already-scored assertion result.
 * The base result is never mutated: the merged result is a new object.
 */
export async function runSkepticStage(
  base: AssertionRunResult,
  deps: {
    skeptic: SkepticProvider;
    keenable: SearchProvider;
    /** Override for tests (default 30_000 ms). */
    retryDelayMs?: number;
    /** Calibratable thresholds; defaults to frozen v1.0 in scoring. */
    scorerParams?: ScorerParams;
  },
): Promise<SkepticStageResult> {
  const assertion = base.assertion;
  if (!assertion) {
    return {
      attack: null,
      skepticFailed: false,
      counterSources: [],
      counterGroundedQuotes: 0,
      counterBlockedQuotes: 0,
      merged: base,
    };
  }

  // 1. Attack (one retry on transient failure, then degrade honestly).
  let attack: SkepticAttack | null = null;
  let skepticFailed = false;
  try {
    attack = await deps.skeptic.attack(
      assertion.text,
      buildEvidenceSummary(base),
    );
  } catch {
    await sleep(deps.retryDelayMs ?? SKEPTIC_RETRY_DELAY_MS);
    try {
      attack = await deps.skeptic.attack(
        assertion.text,
        buildEvidenceSummary(base),
      );
    } catch {
      skepticFailed = true;
    }
  }

  if (!attack || attack.counterQueries.length === 0) {
    const merged: AssertionRunResult = skepticFailed
      ? rescoreWithStageFailed(base, deps.scorerParams)
      : base;
    return {
      attack,
      skepticFailed,
      counterSources: [],
      counterGroundedQuotes: 0,
      counterBlockedQuotes: 0,
      merged,
    };
  }

  // 2. Counter-query research through the same Researcher (Tahap 2).
  const counterAssertion: AtomicAssertion = {
    text: assertion.text,
    is_subjective: false,
    requires_private_data: false,
    search_queries: attack.counterQueries.map((q) => q.query),
  };
  const counterResearch = await researchAssertion(
    counterAssertion,
    deps.keenable,
  );

  // 3. Dedupe against base sources by canonical URL; re-id survivors.
  const seen = new Set(
    base.sources.map((s) => canonicalizeUrl(s.canonicalUrl || s.url)),
  );
  const counterSources: EvidenceSource[] = [];
  for (const s of counterResearch.sources) {
    const canon = canonicalizeUrl(s.canonicalUrl || s.url);
    if (seen.has(canon)) continue;
    seen.add(canon);
    counterSources.push({ ...s, id: `src-s${counterSources.length + 1}` });
  }

  // 4. Ground counter quotes with the same Verbatim Guard, merge, re-score.
  // groundAllSources re-grounds ALL merged sources, so its blocked count
  // IS the merged total (do not add the base count again).
  const mergedSources = [...base.sources, ...counterSources];
  const { groundedBySource, hallucinatedBlocked } =
    groundAllSources(mergedSources);
  const counterGroundedQuotes = counterSources.reduce(
    (n, s) =>
      n +
      (groundedBySource.get(s.id) ?? []).filter(
        (q: GroundedQuote) => q.status !== "BLOCKED_HALLUCINATED",
      ).length,
    0,
  );
  const counterBlockedQuotes = counterSources.reduce(
    (n, s) =>
      n +
      (groundedBySource.get(s.id) ?? []).filter(
        (q: GroundedQuote) => q.status === "BLOCKED_HALLUCINATED",
      ).length,
    0,
  );
  const scored = scoreGroundedEvidence(
    mergedSources,
    groundedBySource,
    {
      stageFailed: base.stageFailed || skepticFailed,
      isSubjective: false,
      requiresPrivateData: assertion.requires_private_data,
      nFetched:
        base.sources.filter((s) => s.sourceClass !== "unfetchable").length +
        counterSources.filter((s) => s.sourceClass !== "unfetchable").length,
    },
    deps.scorerParams,
  );

  const merged: AssertionRunResult = {
    claim: base.claim,
    assertion,
    sources: mergedSources,
    groundedBySource: Object.fromEntries(groundedBySource),
    collapse: scored.collapse,
    score: scored.score,
    vgr: scored.vgr,
    rawSourceCount: scored.rawSourceCount,
    eis: scored.eis,
    hallucinatedBlocked,
    leakageFilteredL1:
      base.leakageFilteredL1 + counterResearch.leakageFilteredL1,
    leakageFilteredL2:
      base.leakageFilteredL2 + counterResearch.leakageFilteredL2,
    stageFailed: base.stageFailed || skepticFailed,
  };
  return {
    attack,
    skepticFailed,
    counterSources,
    counterGroundedQuotes,
    counterBlockedQuotes,
    merged,
  };
}

/** Re-score the base evidence with stageFailed = true (Skeptic down). */
function rescoreWithStageFailed(
  base: AssertionRunResult,
  scorerParams?: ScorerParams,
): AssertionRunResult {
  const groundedBySource = new Map<string, GroundedQuote[]>(
    Object.entries(base.groundedBySource),
  );
  const scored = scoreGroundedEvidence(
    base.sources,
    groundedBySource,
    {
      stageFailed: true,
      isSubjective: false,
      requiresPrivateData: base.assertion?.requires_private_data ?? false,
      nFetched: base.sources.filter((s) => s.sourceClass !== "unfetchable")
        .length,
    },
    scorerParams,
  );
  return {
    ...base,
    collapse: scored.collapse,
    score: scored.score,
    vgr: scored.vgr,
    rawSourceCount: scored.rawSourceCount,
    eis: scored.eis,
    stageFailed: true,
  };
}
