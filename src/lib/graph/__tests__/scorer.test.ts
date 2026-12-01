// Unit tests — Deterministic Epistemic Scorer (spec 02 §2, §3.3 worked examples).
// Expected numbers are copied verbatim from the frozen spec.
import { describe, it, expect } from "vitest";
import { scoreAssertion, brierScore, recencyFactor } from "../scorer";
import type { ScorerInput } from "../types";

function base(over: Partial<ScorerInput>): ScorerInput {
  return {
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
    isSubjective: false,
    requiresPrivateData: false,
    nFetched: 0,
    meanRecency: 1,
    ...over,
  };
}

describe("scoreAssertion — spec §3.3 worked examples", () => {
  it("1. Strong Substantiated -> 0.81", () => {
    const out = scoreAssertion(
      base({
        eis: 3,
        eisSup: 3,
        eisPrimary: 2,
        psr: 0.667,
        vgr: 1.0,
        wSup: 2.436,
        wCon: 0,
        nFetched: 3,
        meanRecency: 0.957,
      }),
    );
    expect(out.status).toBe("Substantiated");
    expect(out.confidence).toBeCloseTo(0.81, 2);
    expect(out.capped).toBe(false);
  });

  it("2. Echo-chamber 6->1 -> Unsupported, capped 0.45", () => {
    const out = scoreAssertion(
      base({
        eis: 1,
        eisSup: 1,
        eisPrimary: 0,
        psr: 0,
        vgr: 1.0,
        wSup: 0.436,
        wCon: 0,
        nFetched: 6,
        meanRecency: 0.871,
      }),
    );
    expect(out.status).toBe("Unsupported");
    expect(out.confidence).toBeCloseTo(0.45, 2);
    expect(out.capped).toBe(true);
  });

  it("3. Primary Contradicted -> 0.67", () => {
    const out = scoreAssertion(
      base({
        eis: 3,
        eisSup: 1,
        eisCon: 2,
        eisPrimary: 2,
        eisPrimaryCon: 2,
        psr: 0.667,
        vgr: 0.9,
        wSup: 0.379,
        wCon: 1.871,
        nFetched: 3,
        meanRecency: 0.936,
      }),
    );
    expect(out.status).toBe("Contradicted");
    expect(out.confidence).toBeCloseTo(0.67, 2);
  });

  it("4. Degraded (Skeptic 429) -> Unsupported, capped 0.45", () => {
    const out = scoreAssertion(
      base({
        eis: 3,
        eisSup: 3,
        eisPrimary: 2,
        psr: 0.667,
        vgr: 1.0,
        wSup: 2.436,
        wCon: 0,
        stageFailed: true,
        nFetched: 3,
        meanRecency: 0.957,
      }),
    );
    expect(out.status).toBe("Unsupported");
    expect(out.confidence).toBeCloseTo(0.45, 2);
    expect(out.capped).toBe(true);
  });

  it("5. Total paywall -> Unverifiable, 0.00", () => {
    const out = scoreAssertion(
      base({ eis: 0, vgr: 0, nFetched: 0, meanRecency: 0 }),
    );
    expect(out.status).toBe("Unverifiable");
    expect(out.confidence).toBe(0);
  });

  it("subjective claim -> Non-checkable Opinion, confidence null", () => {
    const out = scoreAssertion(base({ isSubjective: true }));
    expect(out.status).toBe("Non-checkable Opinion");
    expect(out.confidence).toBeNull();
  });

  it("hard invariant: Substantiated is impossible when EIS < 2 or a stage failed", () => {
    for (const over of [
      { eis: 1, eisSup: 1, eisPrimary: 1, psr: 1, vgr: 1, wSup: 1, nFetched: 1 },
      { eis: 3, eisSup: 3, eisPrimary: 2, psr: 1, vgr: 1, wSup: 3, stageFailed: true, nFetched: 3 },
    ]) {
      const out = scoreAssertion(base(over));
      expect(out.status).not.toBe("Substantiated");
      expect(out.confidence ?? 1).toBeLessThanOrEqual(0.45);
    }
  });
});

describe("recencyFactor", () => {
  it("returns 1 for a fresh source, ~0.5 floor for very old ones", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(recencyFactor("2026-11-01T00:00:00Z", now)).toBeCloseTo(0.99, 2);
    expect(recencyFactor("2000-01-01T00:00:00Z", now)).toBeCloseTo(0.5, 2);
    expect(recencyFactor(null, now)).toBe(0.75);
  });
});

describe("brierScore", () => {
  it("is 0 for perfect predictions, 1 for perfectly wrong ones", () => {
    expect(
      brierScore([
        { pSup: 1, labelIsSubstantiated: true },
        { pSup: 0, labelIsSubstantiated: false },
      ]),
    ).toBe(0);
    expect(
      brierScore([
        { pSup: 1, labelIsSubstantiated: false },
        { pSup: 0, labelIsSubstantiated: true },
      ]),
    ).toBe(1);
  });
});
