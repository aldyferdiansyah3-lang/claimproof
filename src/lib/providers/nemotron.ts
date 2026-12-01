// Nemotron Skeptic — NVIDIA NIM (OpenAI-compatible chat completions).
// Model: nvidia/nemotron-3.5-lightning-30b-a3b (Llama-based Nemotron family,
// a different lab and post-training lineage from Gemini).
// Verified live 1 Des 2026 via custom.nvidia connector: valid JSON output,
// correct skeptical counter-queries, verdict_lean "unsupported" on CL-01.
// Reasoning model: max_tokens MUST be >= 1024 or the visible reply can be empty.

import type { SkepticAttack, SkepticProvider } from "./types";

const NIM_URL = "https://integrate.api.nvidia.com/v1/chat/completions";

export class NemotronSkeptic implements SkepticProvider {
  readonly modelId = "nvidia/nemotron-3.5-lightning-30b-a3b";
  readonly family = "Nemotron (NVIDIA NIM, Llama lineage)";

  constructor(private apiKey: string) {
    if (!apiKey) throw new Error("NEMOTRON_API_KEY / NVIDIA_API_KEY is required");
  }

  async attack(assertion: string, evidenceSummary: string): Promise<SkepticAttack> {
    const prompt = [
      "You are the Skeptic in an adversarial claim-audit pipeline.",
      `Claim: "${assertion}"`,
      `Evidence so far: ${evidenceSummary}`,
      "Reply with ONLY a JSON object, no other text:",
      '{"counter_queries": ["<2 search queries for primary sources that could contradict or undermine the claim>"], "weakest_node": "<one sentence naming the weakest evidence node>", "verdict_lean": "supported|unsupported|contradicted"}',
    ].join("\n");

    // Reasoning model: it spends tokens on reasoning_content first; a short
    // max_tokens can return empty visible content. Start at 4096, retry once
    // at 8192 if the reply comes back empty.
    for (const maxTokens of [4096, 8192]) {
      const text = await this.callOnce(prompt, maxTokens);
      const parsed = extractJson(text);
      if (parsed) return parsed;
      if (text.trim().length > 0) {
        throw new Error(
          `Nemotron returned no JSON object: ${text.slice(0, 200)}`,
        );
      }
    }
    throw new Error("Nemotron returned empty content twice (reasoning exhausted max_tokens)");
  }

  private async callOnce(prompt: string, maxTokens: number): Promise<string> {
    const res = await fetch(NIM_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.modelId,
        messages: [{ role: "user", content: prompt }],
        max_tokens: maxTokens,
        temperature: 0.2,
      }),
    });
    if (!res.ok) {
      throw new Error(`Nemotron NIM ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    return String(data.choices?.[0]?.message?.content ?? "");
  }
}

function extractJson(text: string): SkepticAttack | null {
  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "");
  const jsonStart = cleaned.indexOf("{");
  const jsonEnd = cleaned.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd === -1) return null;
  let parsed: {
    counter_queries?: unknown;
    weakest_node?: unknown;
    verdict_lean?: unknown;
  };
  try {
    parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));
  } catch {
    return null;
  }
  const queries: string[] = Array.isArray(parsed.counter_queries)
    ? (parsed.counter_queries as unknown[])
        .filter((q): q is string => typeof q === "string")
        .slice(0, 3)
    : [];
  return {
    counterQueries: queries.map((query) => ({
      query,
      intent: "primary-source" as const,
    })),
    weakestNode: String(parsed.weakest_node ?? ""),
    verdictLean: ["supported", "unsupported", "contradicted"].includes(
      parsed.verdict_lean as string,
    )
      ? (parsed.verdict_lean as "supported" | "unsupported" | "contradicted")
      : "unsupported",
    rawModel: "nvidia/nemotron-3.5-lightning-30b-a3b",
  };
}
