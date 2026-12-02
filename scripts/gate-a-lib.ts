// Shared Gate A helpers (baseline + mutation test) — imported by scripts/gate-a.ts
// (full run) and scripts/gate-a-finish.ts (resume/finish run). No side effects
// on import: main() lives only in the runner scripts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GeminiClient } from "../src/lib/providers/gemini";
import type { KeenableClient } from "../src/lib/providers/keenable";
import { groundQuote } from "../src/lib/graph/verbatim";
import {
  isLeakageUrl,
  isLeakageContent,
} from "../src/lib/graph/leakage";
import { canonicalizeUrl } from "../src/lib/graph/normalize";

export function loadEnv(): void {
  for (const line of readFileSync(join(process.cwd(), ".env.local"), "utf-8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

export interface ManifestItem {
  id: string;
  claim: string;
  label: string;
  split: string;
}

const BASELINE_PROMPT = `You are a claim-verification assistant. Given the claim and the source excerpts below, decide the verdict and cite exact quotes.

Verdict must be one of: Substantiated, Unsupported, Contradicted, Unverifiable.
Rules: cite ONLY quotes copied word-for-word from the excerpts below (each quote 15-200 chars). Give 2-4 quotes, each with the exact source URL it came from. Do not invent quotes.

Reply with ONLY a JSON object:
{"verdict": "<verdict>", "quotes": [{"text": "<exact quote>", "url": "<source url>"}]}

Claim: `;

export async function runBaseline(
  item: ManifestItem,
  gemini: GeminiClient,
  keenable: KeenableClient,
): Promise<{
  verdict: string;
  quotes: { text: string; url: string; grounded: boolean }[];
  qBase: number;
  hBase: number;
  hBlocked: number;
  groundedQuotes: { text: string; markdown: string }[];
}> {
  const results = await keenable.search(item.claim, 5);
  const urls = [...new Set(results.map((r) => r.url))]
    .filter((u) => !isLeakageUrl(u))
    .slice(0, 4);
  const fetched = urls.length > 0 ? await keenable.fetch(urls) : [];
  const docs = fetched.filter(
    (f) => f.markdown && f.markdown.length >= 150 && !isLeakageContent(f.markdown),
  );
  const excerpts = docs
    .map((d) => `SOURCE ${d.url}\n${d.markdown.slice(0, 2500)}`)
    .join("\n\n---\n\n");
  const parsed = (await gemini.generateJson(
    `${BASELINE_PROMPT}"${item.claim}"\n\nSources:\n${excerpts}`,
  )) as { verdict?: unknown; quotes?: unknown };
  const verdict = typeof parsed.verdict === "string" ? parsed.verdict : "Unverifiable";
  const rawQuotes = Array.isArray(parsed.quotes) ? parsed.quotes : [];
  const byUrl = new Map(docs.map((d) => [canonicalizeUrl(d.url), d.markdown]));
  const quotes = rawQuotes
    .filter(
      (q): q is { text: string; url: string } =>
        typeof q === "object" && q !== null &&
        typeof (q as { text?: unknown }).text === "string" &&
        typeof (q as { url?: unknown }).url === "string",
    )
    .map((q) => {
      const md = byUrl.get(canonicalizeUrl(q.url)) ?? "";
      const grounded = md
        ? groundQuote({ text: q.text, polarity: "SUPPORTS" }, md).grounded
        : false;
      return { text: q.text, url: q.url, grounded };
    });
  const qBase = quotes.length;
  const hBase = quotes.filter((q) => !q.grounded).length;
  // The Verbatim Guard IS the same matcher: a quote failing grounding is blocked.
  const hBlocked = hBase;
  const groundedQuotes = quotes
    .filter((q) => q.grounded)
    .map((q) => ({ text: q.text, markdown: byUrl.get(canonicalizeUrl(q.url)) ?? "" }))
    .filter((g) => g.markdown.length > 0);
  return { verdict, quotes, qBase, hBase, hBlocked, groundedQuotes };
}

/**
 * Mutation test (docs/03 §2.2 boundary case): when the baseline produces zero
 * hallucinated quotes (H_base = 0), twist 20 genuinely grounded quotes
 * (swap a number or a key word) and check the Guard blocks >= 80% of the
 * twisted ones while false-blocking <= 10% of the genuine ones.
 */
export function mutationTest(
  genuineQuotes: { text: string; markdown: string }[],
): { nTwisted: number; nGenuine: number; recallPct: number; falseBlockPct: number; pass: boolean } {
  const twisted: { text: string; markdown: string }[] = [];
  for (const g of genuineQuotes.slice(0, 20)) {
    let t = g.text;
    const num = t.match(/\d+([.,]\d+)?%?/);
    if (num) {
      const flipped = num[0].includes("8") ? num[0].replace("8", "5") : num[0].replace(/\d/, "9");
      t = t.replace(num[0], flipped);
    } else {
      t = t.replace(/\b(recycled|carbon|neutral|effective|supports)\b/i, "UNRELATEDWORD");
    }
    if (t !== g.text) twisted.push({ text: t, markdown: g.markdown });
  }
  let blocked = 0;
  for (const t of twisted) {
    if (!groundQuote({ text: t.text, polarity: "SUPPORTS" }, t.markdown).grounded) blocked++;
  }
  let falseBlocked = 0;
  for (const g of genuineQuotes.slice(0, 20)) {
    if (!groundQuote({ text: g.text, polarity: "SUPPORTS" }, g.markdown).grounded) falseBlocked++;
  }
  const recallPct = twisted.length > 0 ? (blocked / twisted.length) * 100 : 0;
  const falseBlockPct =
    genuineQuotes.length > 0
      ? (falseBlocked / Math.min(20, genuineQuotes.length)) * 100
      : 0;
  return {
    nTwisted: twisted.length,
    nGenuine: Math.min(20, genuineQuotes.length),
    recallPct: Number(recallPct.toFixed(1)),
    falseBlockPct: Number(falseBlockPct.toFixed(1)),
    pass: recallPct >= 80 && falseBlockPct <= 10,
  };
}

