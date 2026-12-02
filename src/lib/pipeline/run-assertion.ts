// Wiring Tahap 1 -> Tahap 2 -> Tahap 2b (graph engine) -> Tahap 4 (scorer).
// The graph engine and scorer are NOT modified here; frozen thresholds in
// SCORER_V1 apply unchanged. Day 2 scope: first factual assertion only;
// multi-assertion aggregation lands with the Arbiter (Hari 3).

import { collapseSources, toCollapsible } from "../graph/collapse";
import { sourceWeight } from "../graph/leakage";
import { recencyFactor, scoreAssertion } from "../graph/scorer";
import { SCORER_V1 } from "../graph/types";
import type {
  CollapseResult,
  EvidenceSource,
  GroundedQuote,
  ScorerOutput,
} from "../graph/types";
import { groundSourceQuotes, verbatimGroundingRate } from "../graph/verbatim";
import type { GeminiClient } from "../providers/gemini";
import type { SearchProvider } from "../providers/types";
import { decomposeClaim, type AtomicAssertion } from "./decomposer";
import { researchAssertion } from "./researcher";

export interface AssertionRunResult {
  claim: string;
  assertion: AtomicAssertion | null;
  sources: EvidenceSource[];
  groundedBySource: Record<string, GroundedQuote[]>;
  collapse: CollapseResult | null;
  score: ScorerOutput | null;
  vgr: number;
  rawSourceCount: number;
  eis: number;
  hallucinatedBlocked: number;
  leakageFilteredL1: number;
  leakageFilteredL2: number;
  stageFailed: boolean;
}

export async function runAssertion(
  claim: string,
  deps: { gemini: GeminiClient; keenable: SearchProvider },
): Promise<AssertionRunResult> {
  const assertions = await decomposeClaim(claim, deps.gemini);
  return runAssertionWithAssertions(claim, assertions, deps.keenable);
}

/**
 * Run the pipeline for pre-built assertions (no Gemini call).
 * Used by Gate A completion for single-fact laundering claims whose
 * assertion is the claim itself — documented in scripts/gate-a-finish.ts.
 */
export async function runAssertionWithAssertions(
  claim: string,
  assertions: AtomicAssertion[],
  keenable: SearchProvider,
): Promise<AssertionRunResult> {
  const factual = assertions.find((a) => !a.is_subjective) ?? null;
  const subjective = assertions.length > 0 && assertions.every((a) => a.is_subjective);

  if (subjective || !factual) {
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
      assertion: assertions[0] ?? null,
      sources: [],
      groundedBySource: {},
      collapse: null,
      score,
      vgr: 0,
      rawSourceCount: 0,
      eis: 0,
      hallucinatedBlocked: 0,
      leakageFilteredL1: 0,
      leakageFilteredL2: 0,
      stageFailed: false,
    };
  }

  const research = await researchAssertion(factual, keenable);

  // Verbatim Span Grounding over every claimed quote.
  const groundedBySource = new Map<string, GroundedQuote[]>();
  let totalClaimed = 0;
  let totalGrounded = 0;
  let hallucinatedBlocked = 0;
  for (const s of research.sources) {
    const r = groundSourceQuotes(s.quotes, s.markdown);
    groundedBySource.set(s.id, r.groundedQuotes);
    totalClaimed += r.claimed;
    totalGrounded += r.groundedCount;
    hallucinatedBlocked += r.blockedCount;
  }
  const vgr = verbatimGroundingRate(totalClaimed, totalGrounded);

  // Echo-Chamber Collapse (tau frozen v1.0).
  const collapse = collapseSources(
    toCollapsible(research.sources, groundedBySource),
    SCORER_V1.tau,
  );

  // Scorer inputs from the collapse (spec 02 §1.2).
  const byId = new Map(research.sources.map((s) => [s.id, s]));
  let wSup = 0;
  let wCon = 0;
  let recencySum = 0;
  let recencyCount = 0;
  for (const c of collapse.clusters) {
    if (!c.hasGroundedQuote) continue;
    const root = byId.get(c.rootId);
    const w = sourceWeight(root?.sourceClass ?? "secondary");
    const r = recencyFactor(c.rootPublishedAt);
    if (c.eisSup > 0) wSup += w * r;
    if (c.eisCon > 0) wCon += w * r;
    recencySum += r;
    recencyCount++;
  }
  const meanRecency = recencyCount > 0 ? recencySum / recencyCount : 0;
  const psr = collapse.eis > 0 ? collapse.eisPrimary / collapse.eis : 0;

  const score = scoreAssertion({
    eis: collapse.eis,
    eisSup: collapse.eisSup,
    eisCon: collapse.eisCon,
    eisPrimary: collapse.eisPrimary,
    eisPrimaryCon: collapse.eisPrimaryCon,
    psr,
    vgr,
    wSup,
    wCon,
    stageFailed: false,
    isSubjective: false,
    requiresPrivateData: factual.requires_private_data,
    nFetched: research.nFetched,
    meanRecency,
  });

  return {
    claim,
    assertion: factual,
    sources: research.sources,
    groundedBySource: Object.fromEntries(groundedBySource),
    collapse,
    score,
    vgr,
    rawSourceCount: collapse.rawSourceCount,
    eis: collapse.eis,
    hallucinatedBlocked,
    leakageFilteredL1: research.leakageFilteredL1,
    leakageFilteredL2: research.leakageFilteredL2,
    stageFailed: false,
  };
}
