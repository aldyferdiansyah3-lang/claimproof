// Gemini-as-Skeptic — SAME-family ablation arm (Gate B config B2 ONLY).
// Spec: docs/03-gates.md §3.2. This adapter exists solely to test empirically
// whether a cross-family Skeptic (Nemotron, B1) beats a same-family Skeptic.
// It is NEVER the production Skeptic and must never be presented as one.
// Reuses the Nemotron attack prompt shape so B1/B2 differ only in the model.

import type { GeminiClient } from "./gemini";
import type {
  SkepticAttack,
  SkepticProvider,
} from "./types";

const ATTACK_PROMPT = `You are the Skeptic in an adversarial claim-audit pipeline.
Claim: "{{ASSERTION}}"
Evidence so far: {{EVIDENCE}}
Reply with ONLY a JSON object, no other text:
{"counter_queries": ["<2 search queries for primary sources that could contradict or undermine the claim>"], "weakest_node": "<one sentence naming the weakest evidence node>", "verdict_lean": "supported|unsupported|contradicted"}`;

export class GeminiSkeptic implements SkepticProvider {
  readonly modelId: string;
  readonly family = "Gemini (same family — B2 ablation only)";

  constructor(private gemini: GeminiClient) {
    this.modelId = gemini.modelId;
  }

  async attack(assertion: string, evidenceSummary: string): Promise<SkepticAttack> {
    const prompt = ATTACK_PROMPT.replace("{{ASSERTION}}", assertion).replace(
      "{{EVIDENCE}}",
      evidenceSummary,
    );
    const parsed = (await this.gemini.generateJson(prompt)) as {
      counter_queries?: unknown;
      weakest_node?: unknown;
      verdict_lean?: unknown;
    };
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
      rawModel: this.modelId,
    };
  }
}
