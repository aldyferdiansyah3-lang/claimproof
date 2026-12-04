// Full 5-stage claim runner (Hari 3) — Tahap 1 Decomposer -> Tahap 2
// Researcher -> Tahap 2b Verbatim Grounding + Collapse -> Tahap 3 Skeptic
// (optional) -> Tahap 4 Deterministic Scorer v1.0 -> Tahap 5 Arbiter
// Terkendali (optional).
//
// Retrieval snapshot (Gate B, docs/03 §3.2): the SAME Stage 1+2 output is
// checkpointed once per claim and replayed identically by every ablation
// config (B0/B1/B2), so search variance cannot contaminate the comparison.
// Grounding + collapse + scoring are deterministic replays from the
// snapshot; only the Skeptic's counter-query research and the Arbiter
// narrative are live per config, by design.
//
// Multi-assertion aggregation (aturan Hari 3, weakest-link): a claim is
// Substantiated ONLY when EVERY factual assertion is Substantiated.
// Otherwise the claim takes the worst factual assertion's status, with
// badness rank Contradicted > Unsupported > Unverifiable > Substantiated,
// and that limiting assertion's confidence / p_sup. Subjective (puffery)
// assertions never decide a factual claim. This rule is fixed before the
// Gate B run and applies identically to B0/B1/B2.

import { scoreAssertion } from "../graph/scorer";
import { SCORER_V1_CAL, type ScorerParams } from "../graph/types";
import type {
  EvidenceSource,
  ScorerOutput,
  VerdictStatus,
} from "../graph/types";
import type { GeminiClient } from "../providers/gemini";
import { GeminiSkeptic } from "../providers/gemini-skeptic";
import { NemotronSkeptic } from "../providers/nemotron";
import type {
  SearchProvider,
  SkepticProvider,
} from "../providers/types";
import {
  collectGroundedEvidence,
  runArbiter,
  type ArbiterResult,
} from "./arbiter";
import { decomposeClaim, type AtomicAssertion } from "./decomposer";
import { researchAssertion, type ResearchResult } from "./researcher";
import {
  groundAllSources,
  scoreGroundedEvidence,
  type AssertionRunResult,
} from "./run-assertion";
import { runSkepticStage } from "./skeptic";

export type SkepticMode = "none" | "nemotron" | "gemini";

export interface RetrievalSnapshot {
  manifestId: string | null;
  claim: string;
  runAtUtc: string;
  assertions: AtomicAssertion[];
  researchByAssertion: {
    assertionIndex: number;
    sources: EvidenceSource[];
    leakageFilteredL1: number;
    leakageFilteredL2: number;
    nFetched: number;
  }[];
}

export interface ClaimRunOptions {
  skeptic: SkepticMode;
  runArbiter: boolean;
  /** Replay a checkpointed Stage 1+2 snapshot instead of live calls. */
  snapshot?: RetrievalSnapshot;
  /** Calibratable thresholds; defaults to the frozen Scorer v1.0-cal. */
  scorerParams?: ScorerParams;
}

export interface ClaimRunResult {
  claim: string;
  assertions: AtomicAssertion[];
  perAssertion: AssertionRunResult[];
  status: VerdictStatus;
  confidence: number | null;
  pSup: number;
  reasons: string[];
  /** Limiting (worst) assertion's EIS / raw counts. */
  eis: number;
  rawSourceCount: number;
  vgr: number;
  hallucinatedBlocked: number;
  arbiterViolationsBlocked: number;
  arbiter: ArbiterResult | null;
  skepticMode: SkepticMode;
  skepticFailed: boolean;
  stageFailed: boolean;
  /** True when this run replayed a retrieval snapshot (Gate B). */
  fromSnapshot: boolean;
}

const BADNESS: Record<VerdictStatus, number> = {
  Contradicted: 3,
  Unsupported: 2,
  Unverifiable: 1,
  Substantiated: 0,
  "Non-checkable Opinion": -1,
};

function aggregateScore(
  results: AssertionRunResult[],
): { score: ScorerOutput; limiting: AssertionRunResult } {
  let limiting = results[0];
  for (const r of results) {
    const rStatus = r.score?.status ?? "Unverifiable";
    const lStatus = limiting.score?.status ?? "Unverifiable";
    if (BADNESS[rStatus] > BADNESS[lStatus]) limiting = r;
  }
  const score = limiting.score!;
  const reasons = [...score.reasons];
  if (results.length > 1) {
    reasons.push(
      `Agregasi weakest-link atas ${results.length} asersi faktual; ` +
        `asersi pembatas: "${(limiting.assertion?.text ?? "").slice(0, 120)}".`,
    );
  }
  return { score: { ...score, reasons }, limiting };
}

function scoreOneAssertion(
  assertion: AtomicAssertion,
  research: ResearchResult,
  stageFailed: boolean,
  scorerParams: ScorerParams,
): AssertionRunResult {
  const { groundedBySource, hallucinatedBlocked } = groundAllSources(
    research.sources,
  );
  const scored = scoreGroundedEvidence(
    research.sources,
    groundedBySource,
    {
      stageFailed,
      isSubjective: false,
      requiresPrivateData: assertion.requires_private_data,
      nFetched: research.nFetched,
    },
    scorerParams,
  );
  return {
    claim: "",
    assertion,
    sources: research.sources,
    groundedBySource: Object.fromEntries(groundedBySource),
    collapse: scored.collapse,
    score: scored.score,
    vgr: scored.vgr,
    rawSourceCount: scored.rawSourceCount,
    eis: scored.eis,
    hallucinatedBlocked,
    leakageFilteredL1: research.leakageFilteredL1,
    leakageFilteredL2: research.leakageFilteredL2,
    stageFailed,
  };
}

export async function runClaimFull(
  claim: string,
  deps: {
    gemini: GeminiClient;
    keenable: SearchProvider;
    nemotron?: SkepticProvider;
  },
  opts: ClaimRunOptions,
): Promise<ClaimRunResult> {
  const fromSnapshot = Boolean(opts.snapshot);
  const scorerParams = opts.scorerParams ?? SCORER_V1_CAL;
  const assertions = opts.snapshot
    ? opts.snapshot.assertions
    : await decomposeClaim(claim, deps.gemini);

  const factual = assertions.filter((a) => !a.is_subjective);
  const allSubjective =
    assertions.length > 0 && assertions.every((a) => a.is_subjective);

  if (allSubjective || factual.length === 0) {
    const score = scoreAssertion({
      eis: 0,
      eisSup: 0,
      eisCon: 0,
      eisPrimary: 0,
      eisPrimaryCon: 0,
      psr: 0,
      vgr: 0,
      wSup: 0,
      wCon: 0,
      stageFailed: false,
      isSubjective: true,
      requiresPrivateData: false,
      nFetched: 0,
      meanRecency: 0,
    });
    return {
      claim,
      assertions,
      perAssertion: [],
      status: score.status,
      confidence: score.confidence,
      pSup: score.pSup,
      reasons: score.reasons,
      eis: 0,
      rawSourceCount: 0,
      vgr: 0,
      hallucinatedBlocked: 0,
      arbiterViolationsBlocked: 0,
      arbiter: null,
      skepticMode: opts.skeptic,
      skepticFailed: false,
      stageFailed: false,
      fromSnapshot,
    };
  }

  // Stage 2 (+2b+4) per factual assertion — live or snapshot replay.
  const perAssertion: AssertionRunResult[] = [];
  let skepticFailed = false;
  for (let i = 0; i < factual.length; i++) {
    const assertion = factual[i];
    let research: ResearchResult;
    if (opts.snapshot) {
      const snap = opts.snapshot.researchByAssertion.find(
        (r) => r.assertionIndex === assertions.indexOf(assertion),
      );
      if (!snap) throw new Error(`snapshot missing research for assertion ${i}`);
      research = {
        sources: snap.sources,
        leakageFilteredL1: snap.leakageFilteredL1,
        leakageFilteredL2: snap.leakageFilteredL2,
        nFetched: snap.nFetched,
      };
    } else {
      research = await researchAssertion(assertion, deps.keenable);
    }
    let result = scoreOneAssertion(assertion, research, false, scorerParams);
    result = { ...result, claim };

    // Stage 3 — Skeptic (per assertion, over the merged evidence).
    if (opts.skeptic !== "none") {
      const skeptic: SkepticProvider =
        opts.skeptic === "nemotron"
          ? deps.nemotron ?? new NemotronSkeptic(process.env.NVIDIA_API_KEY ?? process.env.NEMOTRON_API_KEY ?? "")
          : new GeminiSkeptic(deps.gemini);
      const s = await runSkepticStage(result, {
        skeptic,
        keenable: deps.keenable,
        scorerParams,
      });
      result = { ...s.merged, claim };
      if (s.skepticFailed) skepticFailed = true;
    }
    perAssertion.push(result);
  }

  const { score, limiting } = aggregateScore(perAssertion);
  const stageFailed =
    skepticFailed || perAssertion.some((r) => r.stageFailed);

  // Stage 5 — Arbiter Terkendali (narrative only; never changes the verdict).
  let arbiter: ArbiterResult | null = null;
  let arbiterViolationsBlocked = 0;
  if (opts.runArbiter) {
    const groundedEvidence = perAssertion.flatMap((r) =>
      collectGroundedEvidence(
        r.groundedBySource,
        r.sources.map((s) => ({
          id: s.id,
          url: s.url,
          sourceClass: s.sourceClass,
        })),
      ),
    );
    arbiter = await runArbiter(
      {
        claim,
        status: score.status,
        confidence: score.confidence,
        eis: limiting.eis,
        rawSourceCount: limiting.rawSourceCount,
        reasons: score.reasons,
        groundedEvidence,
      },
      deps.gemini,
    );
    arbiterViolationsBlocked = arbiter.violationsBlocked;
  }

  return {
    claim,
    assertions,
    perAssertion,
    status: score.status,
    confidence: score.confidence,
    pSup: score.pSup,
    reasons: score.reasons,
    eis: limiting.eis,
    rawSourceCount: limiting.rawSourceCount,
    vgr: limiting.vgr,
    hallucinatedBlocked: perAssertion.reduce(
      (n, r) => n + r.hallucinatedBlocked,
      0,
    ),
    arbiterViolationsBlocked,
    arbiter,
    skepticMode: opts.skeptic,
    skepticFailed,
    stageFailed,
    fromSnapshot,
  };
}
