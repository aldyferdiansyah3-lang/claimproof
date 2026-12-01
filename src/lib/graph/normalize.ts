// Text normalization shared by Verbatim Span Grounding and Echo-Chamber Collapse.
// Spec: docs/02-scorer-collapse-spec.md §5.1 (verbatim) and §4.1 step 1 (collapse).

/** Normalize text for comparison: NFKC, lowercase, typographic punctuation,
 *  markdown decoration stripped, whitespace collapsed. */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/­/g, "")
    // Markdown link [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Word tokens of normalized text (keeps digits and % for numeric fidelity). */
export function tokenize(normalized: string): string[] {
  if (!normalized) return [];
  return normalized.split(" ").filter((t) => t.length > 0);
}

/** Character n-grams of a string (used for trigram similarity). */
export function charNgrams(s: string, n: number): Set<string> {
  const out = new Set<string>();
  if (s.length < n) {
    if (s.length > 0) out.add(s);
    return out;
  }
  for (let i = 0; i <= s.length - n; i++) out.add(s.slice(i, i + n));
  return out;
}

/** Jaccard similarity between two sets. 0 when both are empty. */
export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Word n-shingles of a token list (spec §4.1 step 2).
 *  Falls back to max(3, m)-gram words when m < 8, then char 3-grams when m < 3. */
export function wordShingles(tokens: string[]): Set<string> {
  const m = tokens.length;
  if (m === 0) return new Set();
  if (m < 3) {
    return charNgrams(tokens.join(" "), 3);
  }
  const n = Math.min(8, Math.max(3, m));
  const out = new Set<string>();
  for (let i = 0; i <= m - n; i++) out.add(tokens.slice(i, i + n).join(" "));
  return out;
}

/** Core numeric / percentage tokens in a normalized quote (e.g. "85%").
 *  Used by the trigram fallback guard: a grounded span must contain them all. */
export function coreNumericTokens(normalized: string): string[] {
  const matches = normalized.match(/\d+([.,]\d+)?%?/g);
  return matches ? [...new Set(matches)] : [];
}

/** Canonicalize a URL for root comparison: force https, strip www.,
 *  drop tracking params (utm_*, fbclid, gclid, ref), drop fragment + trailing slash. */
export function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.protocol = "https:";
    u.hostname = u.hostname.replace(/^www\./, "");
    for (const key of [...u.searchParams.keys()]) {
      if (
        key.startsWith("utm_") ||
        key === "fbclid" ||
        key === "gclid" ||
        key === "ref"
      ) {
        u.searchParams.delete(key);
      }
    }
    u.hash = "";
    let out = u.toString();
    if (out.endsWith("/")) out = out.slice(0, -1);
    return out;
  } catch {
    return raw.trim().toLowerCase().replace(/\/$/, "");
  }
}

/** Extract outbound URLs from Keenable markdown (links + bare URLs). */
export function extractOutboundUrls(markdown: string): string[] {
  const urls = new Set<string>();
  const linkRe = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(markdown)) !== null) urls.add(m[1]);
  const bareRe = /https?:\/\/[^\s)>"']+/g;
  while ((m = bareRe.exec(markdown)) !== null) {
    urls.add(m[0].replace(/[.,;:]$/, ""));
  }
  return [...urls].map(canonicalizeUrl);
}
