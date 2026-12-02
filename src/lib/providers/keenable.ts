// Keenable search + fetch client (REST, Bearer key).
// Endpoints verified live 1 Des 2026: POST /v1/search {query, max_results},
// POST /v1/fetch {urls: [...]} -> {results: [{url, title, content}]}.
// Account: $200 prepaid (50,000 requests, never expires) + 100k free/month.

import type { SearchProvider, SearchResult } from "./types";

const BASE = "https://api.keenable.ai/v1";

export class KeenableClient implements SearchProvider {
  constructor(private apiKey: string) {
    if (!apiKey) throw new Error("KEENABLE_API_KEY is required");
  }

  private async post(path: string, payload: unknown): Promise<unknown> {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(payload),
      redirect: "manual",
      // No hung connections (a stalled Keenable call failed Gate A run 2 silently).
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      throw new Error(`Keenable ${path} ${res.status}: ${await res.text()}`);
    }
    return res.json();
  }

  async search(query: string, maxResults = 5): Promise<SearchResult[]> {
    const data = (await this.post("/search", {
      query,
      max_results: maxResults,
    })) as { results?: { title?: string; url?: string; markdown?: string; content?: string; snippet?: string }[] };
    return (data.results ?? []).map((r) => ({
      title: r.title ?? "",
      url: r.url ?? "",
      markdown: String(r.markdown ?? r.content ?? r.snippet ?? ""),
    }));
  }

  async fetch(
    urls: string[],
  ): Promise<{ url: string; title: string; markdown: string }[]> {
    const data = (await this.post("/fetch", { urls })) as {
      results?: { url?: string; title?: string; content?: string; markdown?: string }[];
    };
    return (data.results ?? []).map((r) => ({
      url: r.url ?? "",
      title: r.title ?? "",
      markdown: String(r.content ?? r.markdown ?? ""),
    }));
  }
}
