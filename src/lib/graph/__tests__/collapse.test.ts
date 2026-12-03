// Unit tests — Echo-Chamber Collapse (spec 02 §4).
import { describe, it, expect } from "vitest";
import {
  collapseSources,
  toCollapsible,
  type CollapsibleSource,
} from "../collapse";
import type { EvidenceSource, GroundedQuote } from "../types";

function src(
  id: string,
  quote: string,
  opts: Partial<CollapsibleSource> = {},
): CollapsibleSource {
  return {
    id,
    canonicalUrl: `https://example.com/${id}`,
    publishedAt: "2025-01-01T00:00:00Z",
    sourceClass: "secondary",
    outboundRoots: [],
    groundedQuotes: [
      { text: quote, polarity: "SUPPORTS", status: "GROUNDED_EXACT" },
    ],
    ...opts,
  };
}

const ECHO_QUOTE =
  "The average human attention span fell to 8 seconds in 2015, shorter than a goldfish at 9 seconds, according to the Microsoft Canada survey";

describe("collapseSources", () => {
  it("collapses 6 echoing blogs into EIS 1", () => {
    const sources = [1, 2, 3, 4, 5, 6].map((i) =>
      src(`blog-${i}`, ECHO_QUOTE, {
        publishedAt: `2025-0${i}-01T00:00:00Z`,
      }),
    );
    const out = collapseSources(sources);
    expect(out.rawSourceCount).toBe(6);
    expect(out.eis).toBe(1);
    expect(out.clusters).toHaveLength(1);
    expect(out.compressionRatio).toBe(
      "Raw Sources: 6 → Effective Independent Sources: 1",
    );
    // Root = earliest published_at.
    expect(out.clusters[0].rootId).toBe("blog-1");
  });

  it("keeps genuinely independent sources apart (EIS 2)", () => {
    const sources = [
      src("a", ECHO_QUOTE),
      src(
        "b",
        "A randomized controlled trial with 400 adults found no significant change in sustained attention after eight weeks of smartphone use",
        { sourceClass: "primary", canonicalUrl: "https://doi.org/10.1000/xyz" },
      ),
    ];
    const out = collapseSources(sources);
    expect(out.eis).toBe(2);
    expect(out.clusters).toHaveLength(2);
  });

  it("merges sources that cite the same outbound root URL", () => {
    const sources = [
      src("x", "Marketing teams repeat the famous eight second attention span statistic in every deck", {
        outboundRoots: ["https://advertising.microsoft.com/en/cl/31966"],
      }),
      src("y", "Sales blogs keep quoting the eight second attention span number from a decade old report", {
        outboundRoots: ["https://advertising.microsoft.com/en/cl/31966"],
      }),
    ];
    const out = collapseSources(sources);
    expect(out.eis).toBe(1);
    expect(out.clusters).toHaveLength(1);
  });

  it("ignores ungrounded quotes (they never enter the collapse)", () => {
    const sources = [
      { ...src("u1", ECHO_QUOTE), groundedQuotes: [] },
      { ...src("u2", ECHO_QUOTE), groundedQuotes: [] },
    ];
    const out = collapseSources(sources);
    expect(out.eis).toBe(0);
  });

  it("counts EIS_sup / EIS_con / EIS_primary per cluster", () => {
    const sources = [
      src("p1", "Peer reviewed meta analysis contradicts the eight second attention span myth entirely", {
        sourceClass: "primary",
        groundedQuotes: [
          {
            text: "Peer reviewed meta analysis contradicts the eight second attention span myth entirely",
            polarity: "CONTRADICTS",
            status: "GROUNDED_EXACT",
          },
        ],
      }),
      src("s1", ECHO_QUOTE),
    ];
    const out = collapseSources(sources);
    expect(out.eis).toBe(2);
    expect(out.eisCon).toBe(1);
    expect(out.eisPrimary).toBe(1);
    expect(out.eisPrimaryCon).toBe(1);
  });
});

describe("toCollapsible (Hari 3 fix)", () => {
  it("drops BLOCKED_HALLUCINATED quotes so they never create EIS", () => {
    const evidence: EvidenceSource[] = [
      {
        id: "src-1",
        url: "https://example.com/hallucinated",
        canonicalUrl: "https://example.com/hallucinated",
        publishedAt: null,
        sourceClass: "secondary",
        markdown: "Unrelated page text with no matching quote.",
        outboundRoots: [],
        quotes: [{ text: ECHO_QUOTE, polarity: "SUPPORTS" }],
      },
    ];
    const groundedBySource = new Map<string, GroundedQuote[]>([
      [
        "src-1",
        [
          {
            text: ECHO_QUOTE,
            polarity: "SUPPORTS",
            status: "BLOCKED_HALLUCINATED",
          },
        ],
      ],
    ]);
    const collapsible = toCollapsible(evidence, groundedBySource);
    expect(collapsible[0].groundedQuotes).toHaveLength(0);
    const out = collapseSources(collapsible);
    expect(out.eis).toBe(0);
    expect(out.clusters[0].hasGroundedQuote).toBe(false);
  });
});
