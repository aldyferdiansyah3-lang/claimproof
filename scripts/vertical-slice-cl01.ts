// Vertical slice runner — CL-01 goldfish 8s (Day 1).
// Reads the frozen Keenable snapshot, applies the L2 leakage filter,
// extracts candidate quote sentences deterministically (stand-in for the
// Tahap 2 Researcher, which lands Day 2), then runs Verbatim Span Grounding
// + Echo-Chamber Collapse + Deterministic Scorer on REAL web data.
//
// Polarity heuristic (slice-only, documented): a quote sentence containing
// debunk language (myth / no evidence / false / misleading / debunk) counts
// as CONTRADICTS, otherwise SUPPORTS. Real polarity comes from the
// Researcher/Skeptic in Day 2-3.
//
// Usage: npx tsx scripts/vertical-slice-cl01.ts
// Output: eval/snapshots/cl-01-vertical-slice-result.json (printed + saved).

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { groundSourceQuotes } from "../src/lib/graph/verbatim";
import {
  collapseSources,
  toCollapsible,
} from "../src/lib/graph/collapse";
import { scoreAssertion, recencyFactor } from "../src/lib/graph/scorer";
import {
  isLeakageContent,
  classifySource,
  sourceWeight,
} from "../src/lib/graph/leakage";
import {
  extractOutboundUrls,
  canonicalizeUrl,
} from "../src/lib/graph/normalize";
import type {
  EvidenceSource,
  GroundedQuote,
} from "../src/lib/graph/types";

interface SnapshotSource {
  url: string;
  title: string;
  status: string;
  markdown: string;
  sha256: string;
}

interface Snapshot {
  case_id: string;
  claim: string;
  query: string;
  fetched_at_utc: string;
  leakage_filtered_l1_count: number;
  sources: SnapshotSource[];
}

const DEBUNK_RE = /myth|no evidence|not true|false|misleading|debunk|no scientific/i;
const QUOTE_RE = /(8|eight)\s*seconds?/i;

function extractQuoteSentences(markdown: string): string[] {
  const flat = markdown.replace(/\s+/g, " ");
  const sentences = flat.split(/(?<=[.!?])\s+/);
  const out: string[] = [];
  for (const s of sentences) {
    const clean = s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
    if (QUOTE_RE.test(clean) && clean.length >= 40 && clean.length <= 400) {
      out.push(clean);
    }
  }
  return [...new Set(out)].slice(0, 3);
}

function main(): void {
  const snapPath = join(
    process.cwd(),
    "eval",
    "snapshots",
    "cl-01-goldfish-8s.json",
  );
  const snap: Snapshot = JSON.parse(readFileSync(snapPath, "utf-8"));
  console.log(`[slice] case ${snap.case_id}: ${snap.claim}`);
  console.log(`[slice] snapshot ${snap.fetched_at_utc}, ${snap.sources.length} sources`);

  const sources: EvidenceSource[] = [];
  const groundedBySource = new Map<string, GroundedQuote[]>();
  let l2Dropped = 0;
  let totalClaimed = 0;
  let totalGrounded = 0;
  let totalBlocked = 0;

  snap.sources.forEach((s, i) => {
    const id = `src-${i + 1}`;
    if (s.status !== "FETCHED" || !s.markdown) {
      sources.push({
        id,
        url: s.url,
        canonicalUrl: canonicalizeUrl(s.url),
        publishedAt: null,
        sourceClass: "unfetchable",
        markdown: "",
        outboundRoots: [],
        quotes: [],
      });
      return;
    }
    if (isLeakageContent(s.markdown)) {
      l2Dropped++;
      console.log(`[slice] L2 dropped (leakage content): ${s.url}`);
      return;
    }
    const sourceClass = classifySource(s.url);
    const quotes = extractQuoteSentences(s.markdown).map((text) => ({
      text,
      polarity: (DEBUNK_RE.test(text) ? "CONTRADICTS" : "SUPPORTS") as
        | "SUPPORTS"
        | "CONTRADICTS",
    }));
    const grounded = groundSourceQuotes(quotes, s.markdown);
    totalClaimed += grounded.claimed;
    totalGrounded += grounded.groundedCount;
    totalBlocked += grounded.blockedCount;
    console.log(
      `[slice] ${s.url.slice(0, 70)} | class=${sourceClass} quotes=${grounded.claimed} grounded=${grounded.groundedCount} blocked=${grounded.blockedCount}`,
    );
    sources.push({
      id,
      url: s.url,
      canonicalUrl: canonicalizeUrl(s.url),
      publishedAt: null, // Keenable fetch returns no published_at (Day 2: extract from content)
      sourceClass,
      markdown: s.markdown,
      outboundRoots: extractOutboundUrls(s.markdown),
      quotes,
    });
    groundedBySource.set(
      id,
      grounded.groundedQuotes.filter(
        (q) => q.status !== "BLOCKED_HALLUCINATED",
      ),
    );
  });

  const vgr = totalClaimed > 0 ? totalGrounded / totalClaimed : 0;
  const collapsible = toCollapsible(sources, groundedBySource);
  const collapse = collapseSources(collapsible);
  console.log(`[slice] L2 dropped: ${l2Dropped}`);
  console.log(`[slice] VGR = ${totalGrounded}/${totalClaimed} = ${vgr.toFixed(2)}`);
  console.log(`[slice] ${collapse.compressionRatio}`);
  for (const c of collapse.clusters) {
    const root = sources.find((s) => s.id === c.rootId);
    console.log(
      `[slice] cluster ${c.id}: root=${root?.url.slice(0, 60)} members=${c.memberIds.length} grounded=${c.hasGroundedQuote}`,
    );
  }

  // Weights per grounded cluster: w_root * recency(root). publishedAt is null
  // in this slice -> recencyFactor returns the conservative 0.75.
  const refDate = new Date("2026-12-01T00:00:00Z");
  let wSup = 0;
  let wCon = 0;
  const recencies: number[] = [];
  for (const c of collapse.clusters) {
    if (!c.hasGroundedQuote) continue;
    const root = sources.find((s) => s.id === c.rootId)!;
    const w = sourceWeight(root.sourceClass) * recencyFactor(root.publishedAt, refDate);
    recencies.push(recencyFactor(root.publishedAt, refDate));
    if (c.eisCon > 0) wCon += w;
    if (c.eisSup > 0) wSup += w;
  }
  const meanRecency =
    recencies.length > 0
      ? recencies.reduce((a, b) => a + b, 0) / recencies.length
      : 0;

  const verdict = scoreAssertion({
    eis: collapse.eis,
    eisSup: collapse.eisSup,
    eisCon: collapse.eisCon,
    eisPrimary: collapse.eisPrimary,
    eisPrimaryCon: collapse.eisPrimaryCon,
    psr: collapse.eis > 0 ? collapse.eisPrimary / collapse.eis : 0,
    vgr,
    wSup,
    wCon,
    stageFailed: false,
    isSubjective: false,
    requiresPrivateData: false,
    nFetched: sources.filter((s) => s.sourceClass !== "unfetchable").length,
    meanRecency,
  });
  console.log(
    `[slice] VERDICT: ${verdict.status} confidence=${verdict.confidence} pSup=${verdict.pSup.toFixed(2)}`,
  );
  console.log(`[slice] reasons: ${verdict.reasons.join(" ")}`);

  const result = {
    case_id: snap.case_id,
    claim: snap.claim,
    run_at_utc: new Date().toISOString(),
    snapshot_sha256: snap.sources.map((s) => s.sha256).join(","),
    leakage_filtered_l1_count: snap.leakage_filtered_l1_count,
    leakage_filtered_l2_count: l2Dropped,
    quotes: { claimed: totalClaimed, grounded: totalGrounded, blocked: totalBlocked, vgr },
    collapse: {
      raw_sources: collapse.rawSourceCount,
      eis: collapse.eis,
      eis_sup: collapse.eisSup,
      eis_con: collapse.eisCon,
      eis_primary: collapse.eisPrimary,
      clusters: collapse.clusters.map((c) => ({
        root: sources.find((s) => s.id === c.rootId)?.url,
        members: c.memberIds.map(
          (id) => sources.find((s) => s.id === id)?.url,
        ),
      })),
    },
    weights: { w_sup: wSup, w_con: wCon, mean_recency: meanRecency },
    verdict: {
      status: verdict.status,
      confidence: verdict.confidence,
      p_sup: verdict.pSup,
      reasons: verdict.reasons,
    },
    notes: [
      "Quotes extracted deterministically (sentences matching 8/eight seconds); Tahap 2 Researcher (Gemini) lands Day 2.",
      "publishedAt unavailable from Keenable fetch; recency uses conservative 0.75 for all clusters.",
      "Polarity by debunk-word heuristic; real polarity from Researcher/Skeptic Day 2-3.",
    ],
  };
  const outPath = join(
    process.cwd(),
    "eval",
    "snapshots",
    "cl-01-vertical-slice-result.json",
  );
  writeFileSync(outPath, JSON.stringify(result, null, 2));
  console.log(`[slice] wrote ${outPath}`);
}

main();
