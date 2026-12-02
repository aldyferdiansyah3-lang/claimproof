// Decomposer unit tests — mocked Gemini, no live API calls.
import { describe, it, expect } from "vitest";
import { decomposeClaim } from "../decomposer";
import type { GeminiClient } from "../../providers/gemini";

function mockGemini(payload: unknown): GeminiClient {
  return {
    modelId: "mock",
    generateJson: async () => payload,
  } as unknown as GeminiClient;
}

describe("decomposeClaim", () => {
  it("splits a compound factual claim into >= 2 assertions", async () => {
    const gemini = mockGemini({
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
    });
    const out = await decomposeClaim(
      "Our shoes are 100% recycled and carbon neutral.",
      gemini,
    );
    expect(out).toHaveLength(2);
    expect(out[0].text).toContain("100% recycled");
    expect(out.every((a) => !a.is_subjective)).toBe(true);
  });

  it("marks puffery as subjective", async () => {
    const gemini = mockGemini({
      assertions: [
        {
          text: "This is the tastiest coffee in the world.",
          is_subjective: true,
          requires_private_data: false,
          search_queries: [],
        },
      ],
    });
    const out = await decomposeClaim("The tastiest coffee in the world.", gemini);
    expect(out).toHaveLength(1);
    expect(out[0].is_subjective).toBe(true);
  });

  it("keeps '100% recycled' factual, never subjective", async () => {
    const gemini = mockGemini({
      assertions: [
        {
          text: "The bottle is made from 100% recycled plastic.",
          is_subjective: false,
          requires_private_data: false,
          search_queries: ["bottle 100% recycled plastic"],
        },
      ],
    });
    const out = await decomposeClaim(
      "This bottle is 100% recycled plastic.",
      gemini,
    );
    expect(out[0].is_subjective).toBe(false);
  });

  it("flags private-data assertions", async () => {
    const gemini = mockGemini({
      assertions: [
        {
          text: "Our ARR grew 300% last year.",
          is_subjective: false,
          requires_private_data: true,
          search_queries: ["company ARR growth"],
        },
      ],
    });
    const out = await decomposeClaim("Our ARR grew 300% last year.", gemini);
    expect(out[0].requires_private_data).toBe(true);
  });

  it("falls back to the assertion text when search queries are empty", async () => {
    const gemini = mockGemini({
      assertions: [
        {
          text: "Masks block wildfire smoke.",
          is_subjective: false,
          requires_private_data: false,
          search_queries: [],
        },
      ],
    });
    const out = await decomposeClaim("Masks block wildfire smoke.", gemini);
    expect(out[0].search_queries).toEqual(["Masks block wildfire smoke."]);
  });

  it("throws when Gemini returns no valid assertions", async () => {
    const gemini = mockGemini({ assertions: [] });
    await expect(decomposeClaim("Something.", gemini)).rejects.toThrow(
      /no valid assertions/,
    );
  });
});
