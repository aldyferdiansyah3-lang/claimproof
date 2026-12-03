// Tahap 5 — Arbiter Terkendali (Gemini menyusun narasi dari bukti
// ter-grounding SAJA; status/confidence TIDAK boleh diubah).
// Spec: docs/02 §3.2 (validator kode murni, retry maks 2x, fallback narasi
// template) — "Arbiter Violations Blocked" dihitung di sini.
// The Arbiter receives ONLY grounded quotes (BLOCKED_HALLUCINATED never
// reaches it), the frozen scorer verdict, and the claim text. Any attempt
// to change status or confidence (tolerance 0.00) is rejected by pure code,
// retried at most twice, then replaced by a deterministic template narrative.

import type { GeminiClient } from "../providers/gemini";
import type { GroundedQuote, VerdictStatus } from "../graph/types";

export interface ArbiterInput {
  claim: string;
  status: VerdictStatus;
  /** Null only for Non-checkable Opinion. */
  confidence: number | null;
  eis: number;
  rawSourceCount: number;
  reasons: string[];
  /** Grounded quotes only — the caller must filter BLOCKED ones out. */
  groundedEvidence: {
    text: string;
    url: string;
    polarity: string;
    sourceClass: string;
  }[];
}

export interface ArbiterResult {
  narrative: string;
  /** Attempts rejected by the validator for changing status/confidence. */
  violationsBlocked: number;
  attempts: number;
  usedFallback: boolean;
}

const MAX_RETRIES = 2;

const ARBITER_PROMPT = `You are the Arbiter in a claim-audit pipeline. You explain a verdict that has ALREADY been decided by a deterministic scorer. You must NOT change the verdict or the confidence.

Claim: "{{CLAIM}}"
Scorer verdict: {{STATUS}}
Scorer confidence: {{CONFIDENCE}}
Effective Independent Sources: {{EIS}} (raw {{RAW}})
Reasons: {{REASONS}}

Grounded evidence (only these quotes exist; use no other facts):
{{EVIDENCE}}

Write a 2-4 sentence narrative in English explaining WHY this verdict follows from the evidence above. Mention the strongest grounded evidence and the key limitation. Do not invent sources, numbers, or quotes. Do not hedge the verdict.

Reply with ONLY a JSON object, no other text:
{"narrative": "<2-4 sentences>", "status": "{{STATUS}}", "confidence": {{CONFIDENCE_JSON}}}
`;

/** Deterministic template narrative — used when the Arbiter keeps violating. */
export function templateNarrative(input: ArbiterInput): string {
  const conf =
    input.confidence === null
      ? "no confidence score applies"
      : `confidence ${input.confidence.toFixed(3)}`;
  const reasons =
    input.reasons.length > 0 ? ` ${input.reasons.join(" ")}` : "";
  return (
    `Verdict: ${input.status} (${conf}). ` +
    `Effective Independent Sources: ${input.eis} of ${input.rawSourceCount} raw sources, ` +
    `${input.groundedEvidence.length} grounded quote(s) support this assessment.${reasons}`
  );
}

function renderPrompt(input: ArbiterInput): string {
  const evidence = input.groundedEvidence
    .map((e) => `- [${e.sourceClass}] (${e.polarity}) "${e.text}" — ${e.url}`)
    .join("\n");
  // Hari 3 fix: render confidence at FULL precision. The validator requires
  // an exact echo (tolerance 0.00); rendering 0.720 while validating
  // 0.71953125 made every Arbiter attempt a systematic false violation
  // (B1 ASA-01/02: 3/3 violations, template fallback on all claims).
  const confStr =
    input.confidence === null ? "null" : String(input.confidence);
  return ARBITER_PROMPT.replaceAll("{{CLAIM}}", input.claim)
    .replaceAll("{{STATUS}}", input.status)
    .replaceAll("{{CONFIDENCE}}", confStr)
    .replaceAll("{{CONFIDENCE_JSON}}", confStr)
    .replaceAll("{{EIS}}", String(input.eis))
    .replaceAll("{{RAW}}", String(input.rawSourceCount))
    .replaceAll("{{REASONS}}", input.reasons.join(" "))
    .replaceAll("{{EVIDENCE}}", evidence || "(no grounded evidence)");
}

/**
 * Validate one Arbiter reply: status and confidence must equal the scorer's
 * exactly (tolerance 0.00). Returns the narrative on success, null on
 * violation or malformed JSON (malformed JSON is NOT counted as a violation
 * — only an actual status/confidence change is).
 */
export function validateArbiterReply(
  parsed: unknown,
  expected: { status: VerdictStatus; confidence: number | null },
): { ok: true; narrative: string } | { ok: false; violation: boolean } {
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, violation: false };
  }
  const p = parsed as Record<string, unknown>;
  if (typeof p.narrative !== "string" || p.narrative.trim().length === 0) {
    return { ok: false, violation: false };
  }
  const statusOk = p.status === expected.status;
  const confidenceOk =
    expected.confidence === null
      ? p.confidence === null
      : typeof p.confidence === "number" &&
        p.confidence === expected.confidence;
  if (!statusOk || !confidenceOk) {
    return { ok: false, violation: true };
  }
  return { ok: true, narrative: p.narrative.trim() };
}

export async function runArbiter(
  input: ArbiterInput,
  gemini: GeminiClient,
): Promise<ArbiterResult> {
  const expected = { status: input.status, confidence: input.confidence };
  let violationsBlocked = 0;
  let attempts = 0;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    attempts++;
    let parsed: unknown;
    try {
      parsed = await gemini.generateJson(renderPrompt(input));
    } catch {
      // No valid JSON: not a violation, but the attempt is spent.
      continue;
    }
    const checked = validateArbiterReply(parsed, expected);
    if (checked.ok) {
      return {
        narrative: checked.narrative,
        violationsBlocked,
        attempts,
        usedFallback: false,
      };
    }
    if (checked.violation) violationsBlocked++;
  }
  return {
    narrative: templateNarrative(input),
    violationsBlocked,
    attempts,
    usedFallback: true,
  };
}

/** Collect grounded-only evidence lines from per-source grounded quotes. */
export function collectGroundedEvidence(
  groundedBySource: Record<string, GroundedQuote[]>,
  sources: { id: string; url: string; sourceClass: string }[],
): ArbiterInput["groundedEvidence"] {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const out: ArbiterInput["groundedEvidence"] = [];
  for (const [id, quotes] of Object.entries(groundedBySource)) {
    const s = byId.get(id);
    if (!s) continue;
    for (const q of quotes) {
      if (q.status === "BLOCKED_HALLUCINATED") continue;
      out.push({
        text: q.text,
        url: s.url,
        polarity: q.polarity,
        sourceClass: s.sourceClass,
      });
    }
  }
  return out;
}
