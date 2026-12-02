// Researcher unit tests — mocked Keenable, no live API calls.
import { describe, it, expect } from "vitest";
import {
  researchAssertion,
  extractPublishedAt,
} from "../researcher";
import type { AtomicAssertion } from "../decomposer";
import type { SearchProvider } from "../../providers/types";

const ASSERTION: AtomicAssertion = {
  text: "The average human attention span is 8 seconds.",
  is_subjective: false,
  requires_private_data: false,
  search_queries: ["attention span 8 seconds goldfish"],
};

function mockSearcher(
  searchResults: { title: string; url: string; markdown: string }[],
  fetched: { url: string; title: string; markdown: string }[],
): SearchProvider {
  return {
    search: async () => searchResults,
    fetch: async (urls: string[]) =>
      fetched.filter((f) => urls.includes(f.url)),
  };
}

const BBC_MD = [
  "# Busting the attention span myth",
  "Published 10 March 2017",
  "There is no scientific evidence that the average human attention span is 8 seconds, shorter than a goldfish.",
  "Psychologists say the 8 seconds figure has no basis in research.",
].join("\n\n");

describe("extractPublishedAt", () => {
  it("extracts 'Published 10 March 2017' as 2017-03-10", () => {
    expect(extractPublishedAt(BBC_MD)).toBe("2017-03-10");
  });

  it("extracts US-style 'March 10, 2017'", () => {
    expect(extractPublishedAt("News. March 10, 2017. Body text here.")).toBe(
      "2017-03-10",
    );
  });

  it("extracts ISO dates", () => {
    expect(extractPublishedAt("Updated 2024-01-16. Body.")).toBe("2024-01-16");
  });

  it("returns null when no date is present", () => {
    expect(extractPublishedAt("No dates anywhere in this text.")).toBeNull();
  });
});

describe("researchAssertion", () => {
  it("L1 drops asa.org.uk URLs before fetch", async () => {
    const searcher = mockSearcher(
      [
        { title: "ASA ruling", url: "https://www.asa.org.uk/rulings/x.html", markdown: "" },
        { title: "BBC myth", url: "https://www.bbc.com/news/health-38896790", markdown: "" },
      ],
      [{ url: "https://www.bbc.com/news/health-38896790", title: "BBC", markdown: BBC_MD }],
    );
    const out = await researchAssertion(ASSERTION, searcher);
    expect(out.leakageFilteredL1).toBe(1);
    expect(out.sources).toHaveLength(1);
    expect(out.sources[0].url).toContain("bbc.com");
  });

  it("L2 drops documents containing 'fact check'", async () => {
    const searcher = mockSearcher(
      [{ title: "FC", url: "https://example.com/fc", markdown: "" }],
      [
        {
          url: "https://example.com/fc",
          title: "FC",
          markdown:
            "This fact check rates the claim false. The attention span is 8 seconds according to some sources, but the fact check article explains why the figure has no basis in any peer-reviewed research at all.",
        },
      ],
    );
    const out = await researchAssertion(ASSERTION, searcher);
    expect(out.leakageFilteredL2).toBe(1);
    expect(out.sources).toHaveLength(0);
  });

  it("extracts publishedAt and quote candidates from fetched markdown", async () => {
    const searcher = mockSearcher(
      [{ title: "BBC", url: "https://www.bbc.com/news/health-38896790", markdown: "" }],
      [{ url: "https://www.bbc.com/news/health-38896790", title: "BBC", markdown: BBC_MD }],
    );
    const out = await researchAssertion(ASSERTION, searcher);
    expect(out.nFetched).toBe(1);
    expect(out.sources[0].publishedAt).toBe("2017-03-10");
    expect(out.sources[0].sourceClass).toBe("secondary");
    expect(out.sources[0].quotes.length).toBeGreaterThan(0);
    expect(
      out.sources[0].quotes.some((q) => q.polarity === "CONTRADICTS"),
    ).toBe(true);
  });

  it("marks short/unfetchable pages as unfetchable nodes", async () => {
    const searcher = mockSearcher(
      [{ title: "Paywall", url: "https://example.com/pay", markdown: "" }],
      [],
    );
    const out = await researchAssertion(ASSERTION, searcher);
    expect(out.sources).toHaveLength(1);
    expect(out.sources[0].sourceClass).toBe("unfetchable");
    expect(out.nFetched).toBe(0);
  });
});
