// Provider abstractions — CLAIMPROOF pipeline stages.
// Spec: audit Opus §5 — Skeptic MUST be a non-Gemini model family.
// Locked Day 1: Nemotron (NVIDIA NIM) via custom.nvidia connector.
// No vendor name that is not used in production may appear in code, docs,
// or tags (audit honesty rule).

export interface CounterQuery {
  query: string;
  intent: "primary-source" | "contradiction" | "recency" | "methodology";
}

export interface SkepticAttack {
  counterQueries: CounterQuery[];
  weakestNode: string;
  verdictLean: "supported" | "unsupported" | "contradicted";
  rawModel: string;
}

export interface SkepticProvider {
  readonly modelId: string;
  readonly family: string;
  /** Ask the Skeptic to attack the current evidence graph for one assertion. */
  attack(assertion: string, evidenceSummary: string): Promise<SkepticAttack>;
}

export interface SearchResult {
  title: string;
  url: string;
  markdown: string;
}

export interface SearchProvider {
  search(query: string, maxResults: number): Promise<SearchResult[]>;
  /** Fetch full markdown for each URL (Keenable /v1/fetch). */
  fetch(urls: string[]): Promise<{ url: string; title: string; markdown: string }[]>;
}
