// Tahap 1 — Decomposer (Gemini, structured JSON output).
// Spec: docs/01-market-eval-set.md §2.2 (Non-checkable Opinion), docs/02 §2 Priority 1.
// Splits a raw claim into atomic falsifiable assertions; marks subjective puffery
// and private-data assertions so the pipeline can stop or request evidence early.

import type { GeminiClient } from "../providers/gemini";

export interface AtomicAssertion {
  text: string;
  is_subjective: boolean;
  requires_private_data: boolean;
  search_queries: string[];
}

const MAX_ASSERTIONS = 4;
const MAX_QUERIES_PER_ASSERTION = 3;

const DECOMPOSER_PROMPT = `You are the Decomposer in an adversarial claim-audit pipeline for marketing, green, and health claims compliance. Split the claim into ATOMIC assertions: one testable fact per assertion.

Rules:
- Split compound claims (e.g. "X is 100% recycled and carbon neutral" -> two assertions).
- Keep each assertion a single falsifiable fact, in English, quoting numbers and brand names exactly.
- is_subjective = true ONLY for subjective advertising puffery that cannot be falsified (e.g. "the best coffee in the world", "the most comfortable shoes"). NEVER mark a factual claim (percentages, "100% recycled", "clinically proven", "carbon neutral", statistics) as subjective.
- requires_private_data = true ONLY when the assertion needs non-public internal data (ARR, churn, margins, internal sales figures).
- search_queries: 2-3 specific English web-search queries per assertion (include brand/number when present).
- At most 4 assertions. If the claim is a single fact, return exactly 1 assertion.

Reply with ONLY a JSON object, no other text:
{"assertions": [{"text": "<atomic assertion>", "is_subjective": false, "requires_private_data": false, "search_queries": ["<query 1>", "<query 2>"]}]}

Examples:
Claim: "Our shoes are 100% recycled and carbon neutral."
{"assertions": [{"text": "The shoes are made from 100% recycled materials.", "is_subjective": false, "requires_private_data": false, "search_queries": ["shoes 100% recycled materials brand", "recycled content footwear verification"]}, {"text": "The shoes are carbon neutral.", "is_subjective": false, "requires_private_data": false, "search_queries": ["brand shoes carbon neutral claim verification", "carbon neutral footwear offsetting evidence"]}]}

Claim: "The tastiest coffee in the world."
{"assertions": [{"text": "This is the tastiest coffee in the world.", "is_subjective": true, "requires_private_data": false, "search_queries": []}]}

Claim to decompose:
`;

function validateAssertions(raw: unknown): AtomicAssertion[] {
  if (typeof raw !== "object" || raw === null) return [];
  const list = (raw as { assertions?: unknown }).assertions;
  if (!Array.isArray(list)) return [];
  const out: AtomicAssertion[] = [];
  for (const item of list.slice(0, MAX_ASSERTIONS)) {
    if (typeof item !== "object" || item === null) continue;
    const a = item as Record<string, unknown>;
    const text = typeof a.text === "string" ? a.text.trim() : "";
    if (text.length < 5) continue;
    const queries = Array.isArray(a.search_queries)
      ? (a.search_queries as unknown[])
          .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
          .map((q) => q.trim())
          .slice(0, MAX_QUERIES_PER_ASSERTION)
      : [];
    out.push({
      text,
      is_subjective: a.is_subjective === true,
      requires_private_data: a.requires_private_data === true,
      search_queries: queries.length > 0 ? queries : [text],
    });
  }
  return out;
}

/** Decompose one raw claim into atomic assertions via Gemini. */
export async function decomposeClaim(
  claim: string,
  gemini: GeminiClient,
): Promise<AtomicAssertion[]> {
  const parsed = await gemini.generateJson(`${DECOMPOSER_PROMPT}"${claim}"`);
  const assertions = validateAssertions(parsed);
  if (assertions.length === 0) {
    throw new Error("Decomposer returned no valid assertions");
  }
  return assertions;
}
