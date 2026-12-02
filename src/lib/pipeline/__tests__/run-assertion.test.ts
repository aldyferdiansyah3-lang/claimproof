// runAssertion wiring tests — fully mocked providers, no live API calls.
import { describe, it, expect } from "vitest";
import { runAssertion } from "../run-assertion";
import type { GeminiClient } from "../../providers/gemini";
import type { SearchProvider } from "../../providers/types";

const MD_PRIMARY = [
  "# Attention research",
  "Published 12 May 2020",
  "The average human attention span is 8 seconds, shorter than a goldfish.",
  "This figure is widely repeated in marketing decks.",
].join("\n\n");

const MD_SECONDARY = [
  "# Attention spans",
  "Published 3 June 2021",
  "Studies show the average human attention span is 8 seconds in the digital age.",
  "Marketers cite the goldfish comparison often.",
].join("\n\n");

function mockGemini(assertions: unknown[]): GeminiClient {
  return {
    modelId: "mock",
    generateJson: async () => ({ assertions }),
  } as unknown as GeminiClient;
}

function mockKeenable(): SearchProvider {
  const docs: Record<string, string> = {
    "https://www.nih.gov/news/attention-span-study": MD_PRIMARY,
    "https://www.bbc.com/news/attention-span": MD_SECONDARY,
  };
  return {
    search: async () => [
      { title: "NIH", url: "https://www.nih.gov/news/attention-span-study", markdown: "" },
      { title: "BBC", url: "https://www.bbc.com/news/attention-span", markdown: "" },
    ],
    fetch: async (urls: string[]) =>
      urls.map((u) => ({ url: u, title: u, markdown: docs[u] ?? "" })),
  };
}

describe("runAssertion", () => {
  it("runs Tahap 1-2b+4 end to end on mocked evidence", async () => {
    const gemini = mockGemini([
      {
        text: "The average human attention span is 8 seconds.",
        is_subjective: false,
        requires_private_data: false,
        search_queries: ["attention span 8 seconds"],
      },
    ]);
    const result = await runAssertion(
      "The average human attention span is 8 seconds.",
      { gemini, keenable: mockKeenable() },
    );
    expect(result.score).not.toBeNull();
    expect(result.eis).toBe(2);
    expect(result.rawSourceCount).toBe(2);
    expect(result.vgr).toBeGreaterThanOrEqual(0.8);
    expect(result.score?.status).toBe("Substantiated");
    expect(result.score?.confidence).not.toBeNull();
  });

  it("returns Non-checkable Opinion without any search when all assertions are subjective", async () => {
    const gemini = mockGemini([
      {
        text: "This is the tastiest coffee in the world.",
        is_subjective: true,
        requires_private_data: false,
        search_queries: [],
      },
    ]);
    let searchCalls = 0;
    const keenable: SearchProvider = {
      search: async () => {
        searchCalls++;
        return [];
      },
      fetch: async () => [],
    };
    const result = await runAssertion("The tastiest coffee in the world.", {
      gemini,
      keenable,
    });
    expect(searchCalls).toBe(0);
    expect(result.score?.status).toBe("Non-checkable Opinion");
    expect(result.score?.confidence).toBeNull();
  });
});
