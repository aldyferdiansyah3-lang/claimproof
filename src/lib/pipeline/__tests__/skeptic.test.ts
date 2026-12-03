// Skeptic stage tests — fully mocked providers, no live API calls.
import { describe, it, expect } from "vitest";
import { runSkepticStage, buildEvidenceSummary } from "../skeptic";
import type { AssertionRunResult } from "../run-assertion";
import type { SearchProvider, SkepticProvider } from "../../providers/types";

const MD_VENDOR = [
  "# Recycled shoes",
  "Our running shoes are made with recycled materials and 50% recycled content.",
  "Shop the sustainable collection today.",
].join("\n\n");

const MD_DEBUNK = [
  "# Independent laboratory analysis",
  "Published 10 March 2024",
  "No evidence that these shoes contain recycled materials; the claim is misleading and the 50% figure is false.",
  "The brand provided no recycled content certification.",
].join("\n\n");

function baseResult(): AssertionRunResult {
  return {
    claim: "Adidas sells Recycled Running Shoes.",
    assertion: {
      text: "Adidas running shoes are made from recycled materials.",
      is_subjective: false,
      requires_private_data: false,
      search_queries: ["adidas recycled running shoes"],
    },
    sources: [
      {
        id: "src-1",
        url: "https://adidas.com/shoes",
        canonicalUrl: "https://adidas.com/shoes",
        publishedAt: null,
        sourceClass: "secondary",
        markdown: MD_VENDOR,
        outboundRoots: [],
        quotes: [
          {
            text: "Our running shoes are made with recycled materials and 50% recycled content.",
            polarity: "SUPPORTS",
          },
        ],
      },
    ],
    groundedBySource: {
      "src-1": [
        {
          text: "Our running shoes are made with recycled materials and 50% recycled content.",
          polarity: "SUPPORTS",
          status: "GROUNDED_EXACT",
        },
      ],
    },
    collapse: null,
    score: null,
    vgr: 1,
    rawSourceCount: 1,
    eis: 1,
    hallucinatedBlocked: 0,
    leakageFilteredL1: 0,
    leakageFilteredL2: 0,
    stageFailed: false,
  };
}

function mockKeenable(docs: Record<string, string>): SearchProvider {
  return {
    search: async () => [
      { title: "NIH study", url: "https://www.nih.gov/news/recycled-study", markdown: "" },
    ],
    fetch: async (urls: string[]) =>
      urls.map((u) => ({ url: u, title: u, markdown: docs[u] ?? "" })),
  };
}

describe("buildEvidenceSummary", () => {
  it("summarises verdict, EIS and grounded quotes only", () => {
    const s = buildEvidenceSummary(baseResult());
    expect(s).toContain("Effective Independent Sources: 1");
    expect(s).toContain("recycled materials");
  });
});

describe("runSkepticStage", () => {
  it("merges counter-evidence and re-scores (contradiction can flip the verdict)", async () => {
    const skeptic: SkepticProvider = {
      modelId: "mock-skeptic",
      family: "mock",
      attack: async () => ({
        counterQueries: [
          { query: "adidas recycled shoes no evidence misleading", intent: "contradiction" },
        ],
        weakestNode: "Only one vendor page supports the claim.",
        verdictLean: "unsupported",
        rawModel: "mock-skeptic",
      }),
    };
    const keenable = mockKeenable({
      "https://www.nih.gov/news/recycled-study": MD_DEBUNK,
    });
    const out = await runSkepticStage(baseResult(), { skeptic, keenable });
    expect(out.skepticFailed).toBe(false);
    expect(out.counterSources.length).toBe(1);
    expect(out.counterGroundedQuotes).toBeGreaterThanOrEqual(1);
    // Counter-evidence adds a second independent cluster (EIS grows).
    expect(out.merged.eis).toBe(2);
    expect(out.merged.rawSourceCount).toBe(2);
  });

  it("dedupes counter-sources already present in the base evidence", async () => {
    const skeptic: SkepticProvider = {
      modelId: "mock-skeptic",
      family: "mock",
      attack: async () => ({
        counterQueries: [
          { query: "adidas recycled shoes", intent: "primary-source" },
        ],
        weakestNode: "Single vendor source.",
        verdictLean: "unsupported",
        rawModel: "mock-skeptic",
      }),
    };
    // Counter-query returns the SAME vendor URL already in the base.
    const keenable: SearchProvider = {
      search: async () => [
        { title: "Adidas", url: "https://adidas.com/shoes", markdown: "" },
      ],
      fetch: async (urls: string[]) =>
        urls.map((u) => ({ url: u, title: u, markdown: MD_VENDOR })),
    };
    const out = await runSkepticStage(baseResult(), { skeptic, keenable });
    expect(out.counterSources.length).toBe(0);
    expect(out.merged.eis).toBe(1);
  });

  it("marks stageFailed (Degradation Cap) when the Skeptic is down after retry", async () => {
    const skeptic: SkepticProvider = {
      modelId: "mock-skeptic",
      family: "mock",
      attack: async () => {
        throw new Error("Nemotron NIM 503: overloaded");
      },
    };
    const out = await runSkepticStage(baseResult(), {
      skeptic,
      keenable: mockKeenable({}),
      retryDelayMs: 0,
    });
    expect(out.skepticFailed).toBe(true);
    expect(out.merged.stageFailed).toBe(true);
    // Base had EIS 1 anyway; cap keeps confidence <= 0.45.
    expect(out.merged.score?.confidence ?? 1).toBeLessThanOrEqual(0.45);
    expect(out.merged.score?.status).not.toBe("Substantiated");
  });
});
