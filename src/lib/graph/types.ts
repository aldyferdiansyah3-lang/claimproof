// CLAIMPROOF — Provenance Graph Engine types (Tahap 2b + Tahap 4).
// Spec: docs/02-scorer-collapse-spec.md v1.0 (frozen 1 Des 2026, pre-run).
// Pure TypeScript, zero LLM calls. Deterministic: same snapshot -> same verdict.

export type VerdictStatus =
  | "Substantiated"
  | "Unsupported"
  | "Contradicted"
  | "Unverifiable"
  | "Non-checkable Opinion";

export type QuotePolarity = "SUPPORTS" | "CONTRADICTS" | "NEUTRAL";

export type GroundingStatus =
  | "GROUNDED_EXACT"
  | "GROUNDED_TRIGRAM"
  | "BLOCKED_HALLUCINATED";

export type SourceClass = "primary" | "secondary" | "unfetchable";

export interface SourceQuote {
  /** Exact quote text as claimed by Researcher / Skeptic. */
  text: string;
  polarity: QuotePolarity;
}

export interface GroundedQuote extends SourceQuote {
  status: GroundingStatus;
  /** Trigram similarity when GROUNDED_TRIGRAM. */
  score?: number;
  /** Char offsets of the match inside the normalized source text. */
  charStart?: number;
  charEnd?: number;
  matchedSpan?: string;
}

export interface EvidenceSource {
  id: string;
  url: string;
  canonicalUrl: string;
  /** ISO 8601 UTC, null when unknown. */
  publishedAt: string | null;
  sourceClass: SourceClass;
  /** Full markdown fetched via Keenable (empty when unfetchable). */
  markdown: string;
  /** Canonical outbound root URLs found in the markdown. */
  outboundRoots: string[];
  quotes: SourceQuote[];
}

export interface SourceCluster {
  id: string;
  memberIds: string[];
  rootId: string;
  rootPublishedAt: string | null;
  /** True when the cluster holds >= 1 grounded quote. */
  hasGroundedQuote: boolean;
  eisSup: number;
  eisCon: number;
  eisPrimary: number;
  eisPrimaryCon: number;
}

export interface CollapseResult {
  clusters: SourceCluster[];
  /** Effective Independent Sources = clusters with >= 1 grounded quote. */
  eis: number;
  eisSup: number;
  eisCon: number;
  eisPrimary: number;
  /** Clusters with a grounded CONTRADICTS quote rooted at a primary source. */
  eisPrimaryCon: number;
  rawSourceCount: number;
  /** "Raw Sources: N -> Effective Independent Sources: EIS" */
  compressionRatio: string;
}

export interface ScorerInput {
  eis: number;
  eisSup: number;
  eisCon: number;
  eisPrimary: number;
  /** Clusters with a grounded CONTRADICTS quote rooted at a primary source. */
  eisPrimaryCon: number;
  /** Primary Source Ratio = EIS_primary / EIS (0 when EIS = 0). */
  psr: number;
  /** Verbatim Grounding Rate = Q_grounded / Q_claimed. */
  vgr: number;
  wSup: number;
  wCon: number;
  stageFailed: boolean;
  isSubjective: boolean;
  requiresPrivateData: boolean;
  /** Number of fetched (non-unfetchable) candidate URLs. */
  nFetched: number;
  /** Mean recency factor over verdict-forming clusters. */
  meanRecency: number;
}

export interface ScorerOutput {
  status: VerdictStatus;
  /** Null for Non-checkable Opinion. */
  confidence: number | null;
  /** P(y = Substantiated) mapping for Brier score (spec 02 §6.3). */
  pSup: number;
  capped: boolean;
  reasons: string[];
}

/** Frozen v1.0 thresholds — see docs/02-scorer-collapse-spec.md §6. */
export const SCORER_V1 = {
  tau: 0.5,
  vgrThreshold: 0.8,
  contradictionRatio: 0.3,
  degradationCap: 0.45,
  trigramThreshold: 0.8,
  confidenceWeights: { eis: 0.45, psr: 0.25, vgr: 0.3 },
  contradictionPenalty: 0.8,
  recencyHalfLifeYears: 5.0,
  recencyFloor: 0.5,
  recencyUnknownPenalty: 0.75,
} as const;

/**
 * The three calibratable thresholds (docs/02 §6.1). The grid search
 * (scripts/calibrate.ts) varies ONLY these; every other SCORER_V1 value
 * is frozen permanently. Production scoring defaults to SCORER_V1_CAL
 * once the Kalibrasi Lock fills it in (docs/03 §4); SCORER_V1 stays as
 * the auditable pre-calibration reference.
 */
export interface ScorerParams {
  tau: number;
  vgrThreshold: number;
  contradictionRatio: number;
}

/** Calibrated scorer (Kalibrasi Lock, Hari 4) — filled by scripts/calibrate.ts.
 * Winner run_id calibrate-2026-12-04: grid 150 kombinasi di kalibrasi n=15
 * (snapshot pasca-polaritas v2-negasi), objektif leksikografis min FSR ->
 * min Brier -> maks akurasi -> maks echo -> min L1 ke prior v1.0.
 * FSR 2/12 (16,7%), Acc 53,3%, Brier 0,1858, echo 2/3. Hanya rho_con yang
 * bergerak dari v1.0 (0,30 -> 0,25); tau dan theta_VGR tetap di prior.
 * JANGAN ubah nilai ini tanpa run kalibrasi baru + entri Log Keputusan. */
export const SCORER_V1_CAL: ScorerParams = {
  tau: 0.5,
  vgrThreshold: 0.8,
  contradictionRatio: 0.25,
};
