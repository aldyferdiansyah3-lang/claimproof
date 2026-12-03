// Gemini client — AI Studio REST (generativelanguage.googleapis.com v1beta).
// Used by Tahap 1 Decomposer (structured JSON output). No other vendor here.
// The API key is read from process.env.GEMINI_API_KEY only; never logged.

const BASE = "https://generativelanguage.googleapis.com/v1beta";

export class GeminiClient {
  readonly modelId: string;

  constructor(
    private apiKey: string,
    // gemini-2.5-flash is retired for this key (404, 2 Des 2026); verified live: gemini-3-flash-preview.
    modelId = "gemini-3-flash-preview",
  ) {
    if (!apiKey) throw new Error("GEMINI_API_KEY is required");
    this.modelId = modelId;
  }

  /** Generate a parsed JSON object. One retry if the reply is not valid JSON. */
  async generateJson(prompt: string): Promise<unknown> {
    const first = await this.callOnce(prompt);
    const parsed = extractJson(first);
    if (parsed !== null) return parsed;
    const retry = await this.callOnce(
      `${prompt}\n\nReply with ONLY a valid JSON object, no other text, no markdown fences.`,
    );
    const parsedRetry = extractJson(retry);
    if (parsedRetry !== null) return parsedRetry;
    throw new Error(
      `Gemini returned no valid JSON object: ${retry.slice(0, 200)}`,
    );
  }

  private async callOnce(prompt: string): Promise<string> {
    // Transient 429/503 (free-tier burst quota) — retry with backoff, max 3.
    let lastError: Error | null = null;
    for (const delayMs of [0, 30_000, 90_000, 180_000]) {
      if (delayMs > 0) await sleep(delayMs);
      try {
        return await this.callOnceInner(prompt);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        // Retry transient quota/availability AND transient transport failures.
        if (!/429|503|fetch failed|ECONNRESET|ETIMEDOUT|TimeoutError|aborted|network|socket hang up/i.test(lastError.message)) throw lastError;
      }
    }
    throw lastError ?? new Error("Gemini call failed");
  }

  private async callOnceInner(prompt: string): Promise<string> {
    const res = await fetch(
      `${BASE}/models/${this.modelId}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
            // Hari 3: 4096 -> 16384. gemini-3-flash-preview is a reasoning
            // model: hidden thinking consumes the SAME output budget, so a
            // 4096 budget truncated baseline replies mid-JSON
            // (finishReason MAX_TOKENS, 3 Des 2026: ASA-07/13/17 + CL-01
            // all failed to parse). Same disease as Nemotron (AGENTS.md).
            maxOutputTokens: 16384,
          },
        }),
        // No hung connections: a stalled call fails fast and hits the retry path.
        signal: AbortSignal.timeout(120_000),
      },
    );
    if (!res.ok) {
      throw new Error(`Gemini ${this.modelId} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
        finishReason?: string;
      }[];
    };
    let text = "";
    for (const c of data.candidates ?? []) {
      for (const p of c.content?.parts ?? []) text += p.text ?? "";
    }
    if (data.candidates?.[0]?.finishReason === "MAX_TOKENS") {
      throw new Error(
        `Gemini ${this.modelId} MAX_TOKENS: reply truncated mid-JSON (${text.length} chars received)`,
      );
    }
    return text;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractJson(text: string): unknown | null {
  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}
