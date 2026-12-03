// Tahap 2 — Researcher (Keenable search + full-markdown fetch).
// Spec: docs/01-market-eval-set.md §3 (two-layer leakage filter), docs/02 §1.1
// (source classes), §4.1 step 4 (outbound roots), §5 (verbatim grounding inputs).
// Keenable fetch does NOT return published_at, so it is extracted from the
// page content/metadata here; null when absent (scorer applies R = 0.75).
// Polarity heuristic is slice-only (same as scripts/vertical-slice-cl01.ts):
// debunk language -> CONTRADICTS, otherwise SUPPORTS. Final polarity comes
// from the Researcher/Skeptic reading, not from this heuristic alone.

import {
  isLeakageUrl,
  isLeakageContent,
  classifySource,
} from "../graph/leakage";
import { canonicalizeUrl, extractOutboundUrls } from "../graph/normalize";
import type { EvidenceSource, SourceQuote } from "../graph/types";
import type { SearchProvider } from "../providers/types";
import type { AtomicAssertion } from "./decomposer";

export interface ResearchResult {
  sources: EvidenceSource[];
  leakageFilteredL1: number;
  leakageFilteredL2: number;
  nFetched: number;
}

const MAX_URLS = 8;
const MAX_QUOTES_PER_SOURCE = 3;
const MIN_QUOTE_LEN = 40;
const MAX_QUOTE_LEN = 400;

/** Debunk language (slice-only heuristic, same pattern as the CL-01 slice). */
const DEBUNK_RE = /myth|no evidence|not true|false|misleading|debunk|no scientific/i;

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

/**
 * Extract a publication date from fetched markdown.
 * Tries, in order: datePublished/published meta, <time datetime>, "Published
 * 10 March 2017" / "March 10, 2017" / ISO "2017-03-10". Returns ISO date
 * (YYYY-MM-DD) or null. Never guesses from the URL or from model memory.
 */
export function extractPublishedAt(markdown: string): string | null {
  const flat = markdown.replace(/\s+/g, " ");
  const candidates: string[] = [];

  // 1. Structured meta: "datePublished": "2017-03-10..." or datePublished: 2017-03-10
  const meta = flat.match(
    /datePublished["']?\s*[:=]\s*["']?(\d{4}-\d{2}-\d{2})/i,
  );
  if (meta) candidates.push(meta[1]);
  const timeTag = flat.match(
    /<time[^>]*datetime=["'](\d{4}-\d{2}-\d{2})/i,
  );
  if (timeTag) candidates.push(timeTag[1]);

  // 2. "Published 10 March 2017" / "10 March 2017" / "March 10, 2017".
  const monthNames = Object.keys(MONTHS).join("|");
  const dmy = flat.match(
    new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})\\s+(\\d{4})\\b`, "i"),
  );
  if (dmy) {
    candidates.push(
      `${dmy[3]}-${MONTHS[dmy[2].toLowerCase()]}-${dmy[1].padStart(2, "0")}`,
    );
  }
  const mdy = flat.match(
    new RegExp(`\\b(${monthNames})\\s+(\\d{1,2}),\\s+(\\d{4})\\b`, "i"),
  );
  if (mdy) {
    candidates.push(
      `${mdy[3]}-${MONTHS[mdy[1].toLowerCase()]}-${mdy[2].padStart(2, "0")}`,
    );
  }

  // 3. Bare ISO date.
  const iso = flat.match(/\b(19\d{2}|20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) candidates.push(iso[0]);

  for (const c of candidates) {
    const d = new Date(`${c}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 1990 && d.getFullYear() <= 2026) {
      return c;
    }
  }
  return null;
}

/** Core tokens of an assertion used to pick candidate quote sentences. */
function assertionKeywords(assertion: string): string[] {
  const stop = new Set([
    "the", "a", "an", "is", "are", "was", "were", "of", "to", "in", "on",
    "for", "and", "or", "that", "this", "with", "from", "than", "by",
  ]);
  return assertion
    .toLowerCase()
    .replace(/[^a-z0-9% ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
}

function extractQuoteCandidates(
  markdown: string,
  assertion: AtomicAssertion,
): SourceQuote[] {
  const flat = markdown.replace(/\s+/g, " ");
  const sentences = flat.split(/(?<=[.!?])\s+/);
  const keywords = assertionKeywords(assertion.text);
  const numericTokens = (assertion.text.match(/\d+([.,]\d+)?%?/g) ?? []).map(
    (t) => t.toLowerCase(),
  );
  const out: SourceQuote[] = [];
  const seen = new Set<string>();
  for (const raw of sentences) {
    const clean = raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`#]+/g, "")
      .trim();
    if (clean.length < MIN_QUOTE_LEN || clean.length > MAX_QUOTE_LEN) continue;
    if (seen.has(clean)) continue;
    const lower = clean.toLowerCase();
    const hasNumber =
      numericTokens.length === 0 ||
      numericTokens.some((n) => lower.includes(n));
    const keywordHits = keywords.filter((k) => lower.includes(k)).length;
    if (!hasNumber && keywordHits < 2) continue;
    // Hari 3 fix: a quote must share >= 1 keyword with the assertion.
    // Previously, assertions without numbers admitted zero-keyword
    // sentences, letting irrelevant sentences in as SUPPORTS quotes that
    // could cancel a genuine primary contradiction in the scorer.
    if (hasNumber && keywordHits < 1) continue;
    seen.add(clean);
    out.push({
      text: clean,
      polarity: DEBUNK_RE.test(clean) ? "CONTRADICTS" : "SUPPORTS",
    });
    if (out.length >= MAX_QUOTES_PER_SOURCE) break;
  }
  return out;
}

/** Research one atomic assertion: search -> L1 -> fetch -> L2 -> extract. */
export async function researchAssertion(
  assertion: AtomicAssertion,
  searcher: SearchProvider,
): Promise<ResearchResult> {
  const seenUrls = new Set<string>();
  const candidates: { title: string; url: string }[] = [];
  let leakageFilteredL1 = 0;

  for (const query of assertion.search_queries) {
    const results = await searcher.search(query, 5);
    for (const r of results) {
      const canon = canonicalizeUrl(r.url);
      if (seenUrls.has(canon)) continue;
      seenUrls.add(canon);
      if (isLeakageUrl(r.url)) {
        leakageFilteredL1++;
        continue;
      }
      candidates.push({ title: r.title, url: r.url });
    }
  }

  const toFetch = candidates.slice(0, MAX_URLS);
  const fetched = toFetch.length > 0
    ? await searcher.fetch(toFetch.map((c) => c.url))
    : [];
  const fetchedByUrl = new Map(
    fetched.map((f) => [canonicalizeUrl(f.url), f]),
  );

  let leakageFilteredL2 = 0;
  let nFetched = 0;
  const sources: EvidenceSource[] = [];
  toFetch.forEach((c, i) => {
    const id = `src-${i + 1}`;
    const doc = fetchedByUrl.get(canonicalizeUrl(c.url));
    if (!doc || !doc.markdown || doc.markdown.length < 150) {
      sources.push({
        id,
        url: c.url,
        canonicalUrl: canonicalizeUrl(c.url),
        publishedAt: null,
        sourceClass: "unfetchable",
        markdown: "",
        outboundRoots: [],
        quotes: [],
      });
      return;
    }
    if (isLeakageContent(doc.markdown)) {
      leakageFilteredL2++;
      return;
    }
    nFetched++;
    sources.push({
      id,
      url: c.url,
      canonicalUrl: canonicalizeUrl(c.url),
      publishedAt: extractPublishedAt(doc.markdown),
      sourceClass: classifySource(c.url),
      markdown: doc.markdown,
      outboundRoots: extractOutboundUrls(doc.markdown),
      quotes: extractQuoteCandidates(doc.markdown, assertion),
    });
  });

  return { sources, leakageFilteredL1, leakageFilteredL2, nFetched };
}
