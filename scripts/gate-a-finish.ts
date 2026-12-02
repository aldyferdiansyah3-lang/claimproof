// Gerbang A — FINISH run (docs/03-gates.md §2).
// Completes the partial Gate A runs of 2 Des 2026, which stalled on Gemini
// free-tier 429/503 bursts + transient transport failures.
// Method (documented, no hidden changes to the gate rules):
//  - A1 baseline: reuses the 8 successful baseline rows from prior runs;
//    the 7 missing claims run ONE Gemini call each, paced 90 s apart to stay
//    under the free-tier burst quota. Same prompt, same leakage filter.
//  - A2 collapse: runs DETERMINISTICALLY (zero Gemini calls) via
//    runAssertionWithAssertions — the 3 laundering claims are single-fact,
//    so the assertion is the claim itself and the search queries below are
//    hand-written (listed verbatim). Researcher + graph engine + scorer are
//    the same production code as the pipeline.
//  - If the completed baseline has H_base = 0, the boundary-case mutation
//    test (20 twisted quotes, docs/03 §2.2) decides A1.
// Output: eval/snapshots/gate-a-results.json (overwrites the partial file).
// Usage: npx tsx scripts/gate-a-finish.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { runAssertionWithAssertions } from "../src/lib/pipeline/run-assertion";
import { canonicalizeUrl } from "../src/lib/graph/normalize";
import {
  loadEnv,
  runBaseline,
  mutationTest,
  type ManifestItem,
} from "./gate-a-lib";
import type { AtomicAssertion } from "../src/lib/pipeline/decomposer";

const PACE_MS = 90_000;

// Hand-written assertions for the 3 calibration laundering claims (A2).
// Each claim is a single falsifiable fact; the assertion IS the claim text.
const CL_ASSERTIONS: Record<string, AtomicAssertion> = {
  "CL-01": {
    text: "The average human attention span is 8 seconds, shorter than a goldfish (9 seconds).",
    is_subjective: false,
    requires_private_data: false,
    search_queries: [
      "human attention span 8 seconds goldfish",
      "attention span goldfish myth BBC",
      "Microsoft attention spans report Statistic Brain",
    ],
  },
  "CL-02": {
    text: "85% of AI projects fail (according to Gartner).",
    is_subjective: false,
    requires_private_data: false,
    search_queries: [
      "85% AI projects fail Gartner",
      "Gartner 85 percent AI projects erroneous outcomes 2018",
      "AI project failure rate Gartner forecast",
    ],
  },
  "CL-04": {
    text: "Every adult must drink at least eight 8-ounce glasses of water a day.",
    is_subjective: false,
    requires_private_data: false,
    search_queries: [
      "drink eight glasses water day myth",
      "8x8 water rule scientific evidence",
      "Valtin eight glasses water day 2002",
    ],
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  loadEnv();
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  if (manifest.manifest_version !== "1.1") {
    throw new Error("Gerbang A requires locked manifest v1.1");
  }
  const cal = manifest.items.filter((x) => x.split === "calibration");
  const outPath = join(process.cwd(), "eval", "snapshots", "gate-a-results.json");
  const prior = JSON.parse(readFileSync(outPath, "utf-8")) as {
    a1?: { rows?: Record<string, unknown>[] };
  };
  const priorBaseline = new Map<string, Record<string, unknown>>(
    (prior?.a1?.rows ?? [])
      .filter((r) => !("error" in r))
      .map((r) => [String(r.id), r]),
  );

  const gemini = new GeminiClient(process.env.GEMINI_API_KEY!);
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);

  // ---- A1: finish the 7 missing baselines, paced ----
  const baselineRows: Record<string, unknown>[] = [];
  let qBaseTotal = 0;
  let hBaseTotal = 0;
  let hBlockedTotal = 0;
  const groundedPool: { text: string; markdown: string }[] = [];
  for (const item of cal) {
    if (priorBaseline.has(item.id)) {
      const row = priorBaseline.get(item.id)!;
      baselineRows.push(row);
      qBaseTotal += Number(row.qBase ?? 0);
      hBaseTotal += Number(row.hBase ?? 0);
      hBlockedTotal += Number(row.hBlocked ?? 0);
      console.log(`[gate-a-finish A1] ${item.id}: reused prior row (Q=${row.qBase} H=${row.hBase})`);
      continue;
    }
    console.log(`[gate-a-finish A1] ${item.id}: pacing ${PACE_MS / 1000}s before call...`);
    await sleep(PACE_MS);
    try {
      const b = await runBaseline(item, gemini, keenable);
      qBaseTotal += b.qBase;
      hBaseTotal += b.hBase;
      hBlockedTotal += b.hBlocked;
      groundedPool.push(...b.groundedQuotes);
      baselineRows.push({
        id: item.id,
        groundTruth: item.label,
        verdict: b.verdict,
        quotes: b.quotes,
        qBase: b.qBase,
        hBase: b.hBase,
        hBlocked: b.hBlocked,
      });
      console.log(`[gate-a-finish A1] ${item.id}: baseline=${b.verdict} Q=${b.qBase} H=${b.hBase}`);
    } catch (err) {
      baselineRows.push({
        id: item.id,
        groundTruth: item.label,
        error: err instanceof Error ? err.message : String(err),
      });
      console.log(`[gate-a-finish A1] ${item.id}: ERROR ${err instanceof Error ? err.message : err}`);
    }
  }

  // ---- A2: deterministic collapse (no Gemini) ----
  const collapseRows = [];
  for (const id of ["CL-01", "CL-02", "CL-04"]) {
    const item = cal.find((x) => x.id === id)!;
    try {
      const r = await runAssertionWithAssertions(
        item.claim,
        [CL_ASSERTIONS[id]],
        keenable,
      );
      const fired = r.eis < r.rawSourceCount && r.rawSourceCount >= 2;
      collapseRows.push({
        id,
        rawSources: r.rawSourceCount,
        eis: r.eis,
        vgr: Number(r.vgr.toFixed(3)),
        status: r.score?.status ?? null,
        confidence: r.score?.confidence ?? null,
        collapseFired: fired,
        method: "deterministic (hand-written assertion, no Gemini call)",
      });
      console.log(
        `[gate-a-finish A2] ${id}: Raw ${r.rawSourceCount} -> EIS ${r.eis} fired=${fired} status=${r.score?.status}`,
      );
    } catch (err) {
      collapseRows.push({ id, error: err instanceof Error ? err.message : String(err) });
      console.log(`[gate-a-finish A2] ${id}: ERROR ${err instanceof Error ? err.message : err}`);
    }
  }

  // ---- Decision ----
  const rBase = qBaseTotal > 0 ? hBaseTotal / qBaseTotal : 0;
  const blockRate = hBaseTotal > 0 ? (hBlockedTotal / hBaseTotal) * 100 : 0;
  const collapseFiredCount = collapseRows.filter((r) => r.collapseFired).length;
  const errors = [
    ...baselineRows.filter((r) => "error" in r),
    ...collapseRows.filter((r) => "error" in r),
  ];

  let a1Pass = false;
  let a1Note = "";
  let mutation: ReturnType<typeof mutationTest> | null = null;
  if (hBaseTotal > 0) {
    a1Pass = blockRate >= 80;
    a1Note = "Guard = same Verbatim Matcher as the audit; every failed quote is blocked by construction.";
  } else if (errors.length === 0) {
    if (groundedPool.length < 20) {
      const need: { text: string; url: string }[] = [];
      for (const row of baselineRows) {
        if (!("quotes" in row)) continue;
        for (const q of row.quotes as { text: string; url: string; grounded: boolean }[]) {
          if (q.grounded && !groundedPool.some((g) => g.text === q.text)) {
            need.push({ text: q.text, url: q.url });
          }
        }
        if (need.length >= 20) break;
      }
      const topUp = need.slice(0, 20);
      if (topUp.length > 0) {
        const docs = await keenable.fetch(topUp.map((t) => t.url));
        const mdByUrl = new Map(docs.map((d) => [canonicalizeUrl(d.url), d.markdown]));
        for (const t of topUp) {
          const md = mdByUrl.get(canonicalizeUrl(t.url)) ?? "";
          if (md.length > 0) groundedPool.push({ text: t.text, markdown: md });
        }
      }
    }
    mutation = mutationTest(groundedPool);
    a1Pass = mutation.pass;
    a1Note = `Mutation test on ${Math.min(20, groundedPool.length)} grounded quotes: recall ${mutation.recallPct}% (need >= 80%), false-block ${mutation.falseBlockPct}% (need <= 10%).`;
  } else {
    a1Note = "Run incomplete (provider errors) — A1 undecidable from this run.";
  }

  const a2Pass = collapseFiredCount >= 2;
  const decision =
    errors.length > 0
      ? "TIDAK SAH — INCOMPLETE (provider errors; rerun, do NOT record as a gate decision)"
      : a1Pass && a2Pass
        ? "LULUS PENUH"
        : !a1Pass
          ? hBaseTotal === 0
            ? "TIDAK SAH — A1 BUTUH UJI MUTASI (H_base=0)"
            : "PERBAIKI GUARD"
          : "PIVOT (Citation Forensics)";

  const out = {
    run_at_utc: new Date().toISOString(),
    manifest_version: manifest.manifest_version,
    gate: "A",
    method_note:
      "Finish run: A1 baselines paced 90s (8 reused rows + 7 fresh); A2 deterministic via runAssertionWithAssertions with hand-written single-fact assertions (no Gemini calls) — see CL_ASSERTIONS in scripts/gate-a-finish.ts.",
    a1: {
      qBase: qBaseTotal,
      hBase: hBaseTotal,
      hBlocked: hBlockedTotal,
      rBase: Number(rBase.toFixed(3)),
      guardBlockRatePct: Number(blockRate.toFixed(1)),
      pass: a1Pass,
      mutation,
      note: a1Note,
      rows: baselineRows,
    },
    a2: {
      collapseFiredCalibration: `${collapseFiredCount}/3`,
      pass: a2Pass,
      note: "Step 1 (calibration only): >= 2/3 fired meets the >= 2/5 rule mathematically without opening holdout CL-03/CL-05.",
      rows: collapseRows,
    },
    decision,
  };
  writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ a1: out.a1.guardBlockRatePct, a1mutation: mutation, a2: out.a2.collapseFiredCalibration, decision }, null, 2));
}

main().catch((err) => {
  console.error("[gate-a-finish] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
