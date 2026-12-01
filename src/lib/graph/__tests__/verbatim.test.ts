// Unit tests — Verbatim Span Grounding (spec 02 §5).
import { describe, it, expect } from "vitest";
import { groundQuote, groundSourceQuotes } from "../verbatim";

const DOC = `
# Busting the attention span myth
The average human attention span fell to 8 seconds in 2015, according to
a Microsoft Canada survey of 2000 participants. The same survey noted
that the attention span of a goldfish is 9 seconds. Researchers caution
that the 8 second figure was widely misreported by news outlets.
`;

describe("groundQuote", () => {
  it("grounds an exact substring (Stage 1)", () => {
    const r = groundQuote(
      {
        text: "The average human attention span fell to 8 seconds in 2015",
        polarity: "SUPPORTS",
      },
      DOC,
    );
    expect(r.grounded).toBe(true);
    expect(r.quote.status).toBe("GROUNDED_EXACT");
    expect(r.quote.charStart).toBeGreaterThanOrEqual(0);
  });

  it("grounds a lightly reworded quote via trigram fallback (Stage 2)", () => {
    // Realistic light edit: punctuation dropped ("2015, according" -> "2015 according").
    const r = groundQuote(
      {
        text: "the average human attention span fell to 8 seconds in 2015 according to a Microsoft Canada survey of 2000 participants",
        polarity: "SUPPORTS",
      },
      DOC,
    );
    expect(r.grounded).toBe(true);
    expect(r.quote.status).toBe("GROUNDED_TRIGRAM");
    expect(r.quote.score).toBeGreaterThanOrEqual(0.8);
  });

  it("documents the trigram boundary: eight -> 8 scores 0.788 < 0.80, blocked", () => {
    // Word-to-digit substitution ("eight" -> "8") shifts 5 chars; the frozen
    // 0.80 threshold (spec 02 §5.2) blocks it. If real data shows this is too
    // strict, Gate A (docs/03-gates.md) is the only place allowed to fix it.
    const r = groundQuote(
      {
        text: "the average human attention span fell to eight seconds in 2015",
        polarity: "SUPPORTS",
      },
      DOC,
    );
    expect(r.grounded).toBe(false);
    expect(r.quote.status).toBe("BLOCKED_HALLUCINATED");
  });

  it("blocks a quote with a twisted number (85% vs 58%)", () => {
    const doc2 =
      "A 2018 industry survey found that 58% of AI projects fail according to Gartner analysts.";
    const r = groundQuote(
      {
        text: "85% of AI projects fail according to Gartner",
        polarity: "SUPPORTS",
      },
      doc2,
    );
    expect(r.grounded).toBe(false);
    expect(r.quote.status).toBe("BLOCKED_HALLUCINATED");
  });

  it("blocks a quote that does not exist in the source at all", () => {
    const r = groundQuote(
      {
        text: "Scientists proved goldfish can read newspapers in 2021",
        polarity: "SUPPORTS",
      },
      DOC,
    );
    expect(r.grounded).toBe(false);
    expect(r.quote.status).toBe("BLOCKED_HALLUCINATED");
  });

  it("blocks trivially short quotes (< 15 chars)", () => {
    const r = groundQuote({ text: "goldfish rule", polarity: "SUPPORTS" }, DOC);
    expect(r.grounded).toBe(false);
    expect(r.quote.status).toBe("BLOCKED_HALLUCINATED");
  });
});

describe("groundSourceQuotes", () => {
  it("counts claimed / grounded / blocked", () => {
    const out = groundSourceQuotes(
      [
        {
          text: "The average human attention span fell to 8 seconds in 2015",
          polarity: "SUPPORTS",
        },
        {
          text: "The moon is made of green cheese",
          polarity: "SUPPORTS",
        },
      ],
      DOC,
    );
    expect(out.claimed).toBe(2);
    expect(out.groundedCount).toBe(1);
    expect(out.blockedCount).toBe(1);
  });
});
