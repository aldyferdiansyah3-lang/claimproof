// Arbiter tests — fully mocked Gemini, no live API calls.
import { describe, it, expect } from "vitest";
import {
  runArbiter,
  validateArbiterReply,
  templateNarrative,
  type ArbiterInput,
} from "../arbiter";
import type { GeminiClient } from "../../providers/gemini";

function input(): ArbiterInput {
  return {
    claim: "The average human attention span is 8 seconds.",
    status: "Unsupported",
    confidence: 0.45,
    eis: 2,
    rawSourceCount: 8,
    reasons: ["EIS_sup=1 < 2 (echo-chamber runtuh / bukti tipis)."],
    groundedEvidence: [
      {
        text: "The average human attention span is 8 seconds.",
        url: "https://example.com/a",
        polarity: "SUPPORTS",
        sourceClass: "secondary",
      },
    ],
  };
}

function mockGemini(replies: unknown[]): GeminiClient {
  let i = 0;
  return {
    modelId: "mock",
    generateJson: async () => {
      const r = replies[Math.min(i++, replies.length - 1)];
      if (r instanceof Error) throw r;
      return r;
    },
  } as unknown as GeminiClient;
}

describe("validateArbiterReply", () => {
  it("accepts an exact status + confidence echo", () => {
    const r = validateArbiterReply(
      { narrative: "Why.", status: "Unsupported", confidence: 0.45 },
      { status: "Unsupported", confidence: 0.45 },
    );
    expect(r.ok).toBe(true);
  });

  it("rejects a changed status as a violation", () => {
    const r = validateArbiterReply(
      { narrative: "Why.", status: "Substantiated", confidence: 0.45 },
      { status: "Unsupported", confidence: 0.45 },
    );
    expect(r).toEqual({ ok: false, violation: true });
  });

  it("rejects a changed confidence as a violation", () => {
    const r = validateArbiterReply(
      { narrative: "Why.", status: "Unsupported", confidence: 0.9 },
      { status: "Unsupported", confidence: 0.45 },
    );
    expect(r).toEqual({ ok: false, violation: true });
  });

  it("rejects a missing narrative without counting a violation", () => {
    const r = validateArbiterReply(
      { status: "Unsupported", confidence: 0.45 },
      { status: "Unsupported", confidence: 0.45 },
    );
    expect(r).toEqual({ ok: false, violation: false });
  });
});

describe("runArbiter", () => {
  it("uses the first valid narrative and counts zero violations", async () => {
    const gemini = mockGemini([
      { narrative: "Two grounded sources agree, but no primary source backs the figure.", status: "Unsupported", confidence: 0.45 },
    ]);
    const out = await runArbiter(input(), gemini);
    expect(out.usedFallback).toBe(false);
    expect(out.violationsBlocked).toBe(0);
    expect(out.attempts).toBe(1);
    expect(out.narrative).toContain("Two grounded sources");
  });

  it("retries after a violation and counts Arbiter Violations Blocked", async () => {
    const gemini = mockGemini([
      { narrative: "Actually substantiated.", status: "Substantiated", confidence: 0.9 },
      { narrative: "The evidence is thin.", status: "Unsupported", confidence: 0.45 },
    ]);
    const out = await runArbiter(input(), gemini);
    expect(out.usedFallback).toBe(false);
    expect(out.violationsBlocked).toBe(1);
    expect(out.attempts).toBe(2);
    expect(out.narrative).toBe("The evidence is thin.");
  });

  it("falls back to the deterministic template after 3 violating attempts", async () => {
    const gemini = mockGemini([
      { narrative: "Flip 1.", status: "Substantiated", confidence: 0.9 },
      { narrative: "Flip 2.", status: "Substantiated", confidence: 0.9 },
      { narrative: "Flip 3.", status: "Substantiated", confidence: 0.9 },
    ]);
    const out = await runArbiter(input(), gemini);
    expect(out.usedFallback).toBe(true);
    expect(out.violationsBlocked).toBe(3);
    expect(out.attempts).toBe(3);
    expect(out.narrative).toContain("Verdict: Unsupported");
  });

  it("falls back to the template when Gemini never returns JSON", async () => {
    const gemini = mockGemini([new Error("no JSON"), new Error("no JSON"), new Error("no JSON")]);
    const out = await runArbiter(input(), gemini);
    expect(out.usedFallback).toBe(true);
    expect(out.violationsBlocked).toBe(0);
    expect(out.narrative).toBe(templateNarrative(input()));
  });

  it("prompts with full-precision confidence so the echo can validate (no false violation)", async () => {
    // Regression: the prompt used to render 0.720 while the validator
    // demanded 0.71953125, so every attempt counted as a violation.
    const long = { ...input(), confidence: 0.71953125 };
    let capturedPrompt = "";
    const gemini = {
      modelId: "mock",
      generateJson: async (prompt: string) => {
        capturedPrompt = prompt;
        return { narrative: "Thin evidence.", status: "Unsupported", confidence: 0.71953125 };
      },
    } as unknown as GeminiClient;
    const out = await runArbiter(long, gemini);
    expect(capturedPrompt).toContain("0.71953125");
    expect(capturedPrompt).not.toContain("0.720");
    expect(out.usedFallback).toBe(false);
    expect(out.violationsBlocked).toBe(0);
    expect(out.attempts).toBe(1);
  });
});
