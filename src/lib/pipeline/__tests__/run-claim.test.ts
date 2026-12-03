// Full claim runner tests — fully mocked providers, no live API calls.
import { describe, it, expect } from "vitest";
import {
  runClaimFull,
  type RetrievalSnapshot,
} from "../run-claim";
import type { GeminiClient } from "../../providers/gemini";
import type {
  SearchProvider,
  SkepticProvider,
} from "../../providers/types";

const MD_VENDOR = [
  "# Recycled shoes",
  "Our running shoes are made with 100% recycled materials and 50% recycled content for maximum comfort and durability.",
  "Shop the sustainable collection today.",
].join("\n\n");

const MD_DEBUNK_PRIMARY = [
  "# Independent laboratory analysis",
  "Published 10 March 2024",
  "No evidence that these shoes contain recycled materials; the claim is misleading and the 50% figure is false according to independent testing.",
  "The carbon neutral claim has no evidence and is misleading; independent testing found no offsets.",
  "The brand provided no recycled content certification.",
].join("\n\n");

function mockGemini(): GeminiClient {
  return {
    modelId: "mock",
    generateJson: async (prompt: string) => {
      if (prompt.includes("Split the claim into ATOMIC assertions")) {
        // Dispatch on the CLAIM part only — the prompt template itself
        // contains a "carbon neutral" example.
        const claimPart = prompt.split("Claim to decompose:")[1] ?? "";
        if (claimPart.includes("carbon neutral")) {
          return {
            assertions: [
              {
                text: "The shoes are made from 100% recycled materials.",
                is_subjective: false,
                requires_private_data: false,
                search_queries: ["shoes 100% recycled materials"],
              },
              {
                text: "The shoes are carbon neutral.",
                is_subjective: false,
                requires_private_data: false,
                search_queries: ["shoes carbon neutral claim"],
              },
            ],
          };
        }
        return {
          assertions: [
            {
              text: "The shoes are made from 100% recycled materials.",
              is_subjective: false,
              requires_private_data: false,
              search_queries: ["shoes 100% recycled materials"],
            },
          ],
        };
      }
      // Arbiter prompt: echo the scorer's verdict exactly.
      const status = /Scorer verdict: (\w+)/.exec(prompt)?.[1] ?? "Unsupported";
      const conf = /Scorer confidence: ([\d.]+|null)/.exec(prompt)?.[1] ?? "null";
      return {
        narrative: "Mock arbiter narrative.",
        status,
        confidence: conf === "null" ? null : Number(conf),
      };
    },
  } as unknown as GeminiClient;
}

function mockKeenable(): SearchProvider {
  return {
    search: async (query: string) => {
      if (query.includes("carbon neutral")) {
        return [
          { title: "NIH study", url: "https://www.nih.gov/news/recycled-study", markdown: "" },
        ];
      }
      return [
        { title: "Vendor", url: "https://adidas.example/shoes", markdown: "" },
      ];
    },
    fetch: async (urls: string[]) =>
      urls.map((u) => ({
        url: u,
        title: u,
        markdown: u.includes("nih.gov") ? MD_DEBUNK_PRIMARY : MD_VENDOR,
      })),
  };
}

function mockNemotron(): SkepticProvider {
  return {
    modelId: "mock-nemotron",
    family: "mock",
    attack: async () => ({
      counterQueries: [
        { query: "shoes recycled no evidence misleading", intent: "contradiction" },
      ],
      weakestNode: "Only a vendor page supports the claim.",
      verdictLean: "unsupported",
      rawModel: "mock-nemotron",
    }),
  };
}

describe("runClaimFull", () => {
  it("aggregates multi-assertion claims weakest-link (Unsupported + Contradicted -> Contradicted)", async () => {
    const out = await runClaimFull(
      "Our shoes are 100% recycled and carbon neutral.",
      { gemini: mockGemini(), keenable: mockKeenable() },
      { skeptic: "none", runArbiter: false },
    );
    expect(out.perAssertion).toHaveLength(2);
    expect(out.perAssertion[0].score?.status).toBe("Unsupported");
    expect(out.perAssertion[1].score?.status).toBe("Contradicted");
    expect(out.status).toBe("Contradicted");
    expect(out.pSup).toBe(out.perAssertion[1].score?.pSup);
  });

  it("runs the Arbiter without changing status/confidence", async () => {
    const out = await runClaimFull(
      "Our shoes are 100% recycled.",
      { gemini: mockGemini(), keenable: mockKeenable() },
      { skeptic: "none", runArbiter: true },
    );
    expect(out.status).toBe("Unsupported");
    expect(out.arbiter).not.toBeNull();
    expect(out.arbiter?.usedFallback).toBe(false);
    expect(out.arbiter?.violationsBlocked).toBe(0);
    expect(out.arbiter?.narrative).toBe("Mock arbiter narrative.");
  });

  it("B1 Skeptic can flip a false-supported-looking claim via primary contradiction", async () => {
    const keenable: SearchProvider = {
      search: async (query: string) => {
        if (query.includes("no evidence")) {
          return [
            { title: "NIH study", url: "https://www.nih.gov/news/recycled-study", markdown: "" },
          ];
        }
        return [
          { title: "Vendor", url: "https://adidas.example/shoes", markdown: "" },
        ];
      },
      fetch: async (urls: string[]) =>
        urls.map((u) => ({
          url: u,
          title: u,
          markdown: u.includes("nih.gov") ? MD_DEBUNK_PRIMARY : MD_VENDOR,
        })),
    };
    const deps = { gemini: mockGemini(), keenable, nemotron: mockNemotron() };
    const b0 = await runClaimFull("Our shoes are 100% recycled.", deps, {
      skeptic: "none",
      runArbiter: false,
    });
    const b1 = await runClaimFull("Our shoes are 100% recycled.", deps, {
      skeptic: "nemotron",
      runArbiter: false,
    });
    expect(b0.status).toBe("Unsupported");
    expect(b1.status).toBe("Contradicted");
    expect(b1.perAssertion[0].eis).toBe(2);
  });

  it("replays a retrieval snapshot deterministically (B0 twice -> identical verdict)", async () => {
    const snapshot: RetrievalSnapshot = {
      manifestId: null,
      claim: "Our shoes are 100% recycled.",
      runAtUtc: "2026-12-03T00:00:00.000Z",
      assertions: [
        {
          text: "The shoes are made from 100% recycled materials.",
          is_subjective: false,
          requires_private_data: false,
          search_queries: ["shoes 100% recycled materials"],
        },
      ],
      researchByAssertion: [
        {
          assertionIndex: 0,
          sources: [
            {
              id: "src-1",
              url: "https://adidas.example/shoes",
              canonicalUrl: "https://adidas.example/shoes",
              publishedAt: null,
              sourceClass: "secondary",
              markdown: MD_VENDOR,
              outboundRoots: [],
              quotes: [
                {
                  text: "Our running shoes are made with 100% recycled materials and 50% recycled content for maximum comfort and durability.",
                  polarity: "SUPPORTS",
                },
              ],
            },
          ],
          leakageFilteredL1: 0,
          leakageFilteredL2: 0,
          nFetched: 1,
        },
      ],
    };
    const deps = { gemini: mockGemini(), keenable: mockKeenable() };
    const r1 = await runClaimFull(snapshot.claim, deps, {
      skeptic: "none",
      runArbiter: false,
      snapshot,
    });
    const r2 = await runClaimFull(snapshot.claim, deps, {
      skeptic: "none",
      runArbiter: false,
      snapshot,
    });
    expect(r1.fromSnapshot).toBe(true);
    expect(r1.status).toBe(r2.status);
    expect(r1.confidence).toBe(r2.confidence);
    expect(r1.eis).toBe(r2.eis);
    expect(r1.status).toBe("Unsupported");
  });

  it("returns Non-checkable Opinion without search when all assertions are subjective", async () => {
    const gemini = {
      modelId: "mock",
      generateJson: async () => ({
        assertions: [
          {
            text: "This is the tastiest coffee in the world.",
            is_subjective: true,
            requires_private_data: false,
            search_queries: [],
          },
        ],
      }),
    } as unknown as GeminiClient;
    let searchCalls = 0;
    const keenable: SearchProvider = {
      search: async () => {
        searchCalls++;
        return [];
      },
      fetch: async () => [],
    };
    const out = await runClaimFull("The tastiest coffee in the world.", {
      gemini,
      keenable,
    }, { skeptic: "none", runArbiter: false });
    expect(searchCalls).toBe(0);
    expect(out.status).toBe("Non-checkable Opinion");
    expect(out.confidence).toBeNull();
  });
});
