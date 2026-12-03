// Echo-Chamber Collapse — citation-laundering detection (Tahap 2b).
// Spec: docs/02-scorer-collapse-spec.md §4.
// 8-gram shingling over grounded quote spans, Jaccard >= tau OR shared outbound
// root URL / direct citation, union-find clustering, root = earliest published_at.
// EIS = number of clusters holding >= 1 grounded quote.

import {
  normalizeText,
  tokenize,
  wordShingles,
  jaccard,
  canonicalizeUrl,
} from "./normalize";
import { SCORER_V1 } from "./types";
import type {
  CollapseResult,
  EvidenceSource,
  GroundedQuote,
  SourceCluster,
} from "./types";

class UnionFind {
  private parent: number[];
  private rank: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
  }

  find(x: number): number {
    if (this.parent[x] !== x) this.parent[x] = this.find(this.parent[x]);
    return this.parent[x];
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) this.parent[ra] = rb;
    else if (this.rank[ra] > this.rank[rb]) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

export interface CollapsibleSource {
  id: string;
  canonicalUrl: string;
  publishedAt: string | null;
  sourceClass: "primary" | "secondary" | "unfetchable";
  outboundRoots: string[];
  /** Grounded quotes only — ungrounded quotes never enter the collapse. */
  groundedQuotes: GroundedQuote[];
}

/** Build collapsible inputs from evidence sources + their grounded quotes.
 * Only quotes that actually passed Verbatim Span Grounding enter the
 * collapse: a BLOCKED_HALLUCINATED quote must never create an EIS cluster
 * or merge clusters on hallucinated text (fixed Hari 3 — Day-2 wiring
 * passed groundSourceQuotes' full list through unfiltered). */
export function toCollapsible(
  sources: EvidenceSource[],
  groundedBySource: Map<string, GroundedQuote[]>,
): CollapsibleSource[] {
  return sources
    .filter((s) => s.sourceClass !== "unfetchable")
    .map((s) => ({
      id: s.id,
      canonicalUrl: canonicalizeUrl(s.canonicalUrl || s.url),
      publishedAt: s.publishedAt,
      sourceClass: s.sourceClass,
      outboundRoots: (s.outboundRoots || []).map(canonicalizeUrl),
      groundedQuotes: (groundedBySource.get(s.id) ?? []).filter(
        (q) => q.status !== "BLOCKED_HALLUCINATED",
      ),
    }));
}

function shingleSet(source: CollapsibleSource): Set<string> {
  const joined = source.groundedQuotes
    .map((q) => normalizeText(q.text))
    .join(" ");
  return wordShingles(tokenize(joined));
}

/**
 * Collapse sources into independent clusters.
 * @param sources collapsible sources (grounded quotes only)
 * @param tau Jaccard threshold (frozen v1.0 = 0.50; calibratable on calibration half only)
 */
export function collapseSources(
  sources: CollapsibleSource[],
  tau: number = SCORER_V1.tau,
): CollapseResult {
  const n = sources.length;
  const uf = new UnionFind(n);
  const shingles = sources.map(shingleSet);
  const rootSets = sources.map((s) => new Set(s.outboundRoots));
  const ownUrls = sources.map((s) => s.canonicalUrl);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sim = jaccard(shingles[i], shingles[j]);
      const sharedRoot =
        [...rootSets[i]].some((r) => rootSets[j].has(r)) ||
        rootSets[i].has(ownUrls[j]) ||
        rootSets[j].has(ownUrls[i]);
      if (sim >= tau || sharedRoot) uf.union(i, j);
    }
  }

  // Group into clusters.
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = uf.find(i);
    const arr = groups.get(r) ?? [];
    arr.push(i);
    groups.set(r, arr);
  }

  // In-degree of internal citation (tie-breaker): how many cluster members
  // link to this source.
  const inDegree = (memberIdxs: number[], targetIdx: number): number => {
    const target = ownUrls[targetIdx];
    let count = 0;
    for (const m of memberIdxs) {
      if (m !== targetIdx && rootSets[m].has(target)) count++;
    }
    return count;
  };

  const clusters: SourceCluster[] = [];
  let k = 0;
  for (const memberIdxs of groups.values()) {
    // Root = earliest published_at; deterministic tie-breakers per spec §4.1.6.
    const sorted = [...memberIdxs].sort((a, b) => {
      const pa = sources[a].publishedAt;
      const pb = sources[b].publishedAt;
      if (pa === null && pb !== null) return 1;
      if (pa !== null && pb === null) return -1;
      if (pa !== null && pb !== null && pa !== pb) return pa < pb ? -1 : 1;
      const da = inDegree(memberIdxs, a);
      const db = inDegree(memberIdxs, b);
      if (da !== db) return db - da;
      const wa = sources[a].sourceClass === "primary" ? 1 : 0;
      const wb = sources[b].sourceClass === "primary" ? 1 : 0;
      if (wa !== wb) return wb - wa;
      return ownUrls[a] < ownUrls[b] ? -1 : ownUrls[a] > ownUrls[b] ? 1 : 0;
    });
    const rootIdx = sorted[0];
    const members = memberIdxs.map((i) => sources[i]);
    const hasGroundedQuote = members.some((m) => m.groundedQuotes.length > 0);
    const eisSup = hasGroundedQuote
      ? members.some((m) =>
          m.groundedQuotes.some((q) => q.polarity === "SUPPORTS"),
        )
        ? 1
        : 0
      : 0;
    const eisCon = hasGroundedQuote
      ? members.some((m) =>
          m.groundedQuotes.some((q) => q.polarity === "CONTRADICTS"),
        )
        ? 1
        : 0
      : 0;
    const eisPrimary =
      hasGroundedQuote && sources[rootIdx].sourceClass === "primary" ? 1 : 0;
    const eisPrimaryCon =
      hasGroundedQuote &&
      sources[rootIdx].sourceClass === "primary" &&
      members.some((m) =>
        m.groundedQuotes.some((q) => q.polarity === "CONTRADICTS"),
      )
        ? 1
        : 0;
    clusters.push({
      id: `cluster-${k++}`,
      memberIds: memberIdxs.map((i) => sources[i].id),
      rootId: sources[rootIdx].id,
      rootPublishedAt: sources[rootIdx].publishedAt,
      hasGroundedQuote,
      eisSup,
      eisCon,
      eisPrimary,
      eisPrimaryCon,
    });
  }

  const groundedClusters = clusters.filter((c) => c.hasGroundedQuote);
  const eis = groundedClusters.length;
  const eisSup = groundedClusters.reduce((s, c) => s + c.eisSup, 0);
  const eisCon = groundedClusters.reduce((s, c) => s + c.eisCon, 0);
  const eisPrimary = groundedClusters.reduce((s, c) => s + c.eisPrimary, 0);
  const eisPrimaryCon = groundedClusters.reduce(
    (s, c) => s + c.eisPrimaryCon,
    0,
  );

  return {
    clusters,
    eis,
    eisSup,
    eisCon,
    eisPrimary,
    eisPrimaryCon,
    rawSourceCount: n,
    compressionRatio: `Raw Sources: ${n} → Effective Independent Sources: ${eis}`,
  };
}
