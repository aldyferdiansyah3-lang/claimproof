// Gerbang A (docs/03-gates.md §2) — Uji A1 baseline vs pipeline + Uji A2 collapse.
// Runs ONLY on calibration_split (n = 15) from the LOCKED manifest v1.1.
// Baseline: 1 Gemini call + Keenable search/fetch with the SAME two-layer
// leakage filter as the pipeline. Pipeline: runAssertion (Tahap 1-2b+4).
// Output: eval/snapshots/gate-a-results.json (full) + summary printed.
// Usage: npx tsx scripts/gate-a.ts [--resume]
// NOTE: long run (~10 min for 15 + 15 live calls). Use --resume to reuse
// successful rows from a prior partial run instead of starting over.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { runAssertion } from "../src/lib/pipeline/run-assertion";
import { canonicalizeUrl } from "../src/lib/graph/normalize";
import {
  loadEnv,
  runBaseline,
  mutationTest,
  type ManifestItem,
} from "./gate-a-lib";

async function main(): Promise<void> {
  loadEnv();
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  const cal = manifest.items.filter((x) => x.split === "calibration");
  if (cal.length !== 15) throw new Error(`expected 15 calibration items, got ${cal.length}`);
  if (manifest.manifest_version !== "1.1") {
    throw new Error("Gerbang A requires locked manifest v1.1");
  }

  const resume = process.argv.includes("--resume");
  const outPath = join(process.cwd(), "eval", "snapshots", "gate-a-results.json");
  let prior: {
    a1?: { rows?: Record<string, unknown>[] };
    a2?: { rows?: Record<string, unknown>[] };
  } | null = null;
  if (resume) {
    try {
      prior = JSON.parse(readFileSync(outPath, "utf-8"));
      console.log("[gate-a] --resume: reusing successful rows from prior run");
    } catch {
      console.log("[gate-a] --resume: no prior results file, running full");
    }
  }
  const priorBaseline = new Map<string, Record<string, unknown>>(
    (prior?.a1?.rows ?? [])
      .filter((r) => !("error" in r))
      .map((r) => [String(r.id), r]),
  );
  const priorCollapse = new Map<string, Record<string, unknown>>(
    (prior?.a2?.rows ?? [])
      .filter((r) => !("error" in r))
      .map((r) => [String(r.id), r]),
  );

  const gemini = new GeminiClient(process.env.GEMINI_API_KEY!);
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);

  // Uji A1 — baseline on all 15 calibration claims.
  const baselineRows = [];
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
      console.log(`[gate-a A1] ${item.id}: reused prior row (Q=${row.qBase} H=${row.hBase})`);
      continue;
    }
    try {
      const b = await runBaseline(item, gemini, keenable);
      qBaseTotal += b.qBase;
      hBaseTotal += b.hBase;
      hBlockedTotal += b.hBlocked;
      groundedPool.push(...b.groundedQuotes);
      baselineRows.push({ id: item.id, groundTruth: item.label, ...b });
      console.log(
        `[gate-a A1] ${item.id}: baseline=${b.verdict} Q=${b.qBase} H=${b.hBase}`,
      );
    } catch (err) {
      baselineRows.push({
        id: item.id,
        groundTruth: item.label,
        error: err instanceof Error ? err.message : String(err),
      });
      console.log(`[gate-a A1] ${item.id}: ERROR ${err instanceof Error ? err.message : err}`);
    }
  }

  // Uji A2 — pipeline collapse on the 3 calibration laundering cases.
  const collapseRows = [];
  for (const id of ["CL-01", "CL-02", "CL-04"]) {
    if (priorCollapse.has(id)) {
      const row = priorCollapse.get(id)!;
      collapseRows.push(row);
      console.log(`[gate-a A2] ${id}: reused prior row (Raw ${row.rawSources} -> EIS ${row.eis})`);
      continue;
    }
    const item = cal.find((x) => x.id === id)!;
    try {
      const r = await runAssertion(item.claim, { gemini, keenable });
      const fired = r.eis < r.rawSourceCount && r.rawSourceCount >= 2;
      collapseRows.push({
        id,
        rawSources: r.rawSourceCount,
        eis: r.eis,
        vgr: Number(r.vgr.toFixed(3)),
        status: r.score?.status ?? null,
        confidence: r.score?.confidence ?? null,
        collapseFired: fired,
      });
      console.log(
        `[gate-a A2] ${id}: Raw ${r.rawSourceCount} -> EIS ${r.eis} fired=${fired} status=${r.score?.status}`,
      );
    } catch (err) {
      collapseRows.push({ id, error: err instanceof Error ? err.message : String(err) });
      console.log(`[gate-a A2] ${id}: ERROR ${err instanceof Error ? err.message : err}`);
    }
  }

  const rBase = qBaseTotal > 0 ? hBaseTotal / qBaseTotal : 0;
  const blockRate = hBaseTotal > 0 ? (hBlockedTotal / hBaseTotal) * 100 : 0;
  const collapseFiredCount = collapseRows.filter((r) => r.collapseFired).length;
  const errors = [
    ...baselineRows.filter((r) => "error" in r),
    ...collapseRows.filter((r) => "error" in r),
  ];

  // A1 decision: H_base > 0 -> Guard Block Rate rule; H_base = 0 -> mutation test.
  let a1Pass = false;
  let a1Note = "";
  let mutation: ReturnType<typeof mutationTest> | null = null;
  if (hBaseTotal > 0) {
    a1Pass = blockRate >= 80;
    a1Note = "Guard = same Verbatim Matcher as the audit; every failed quote is blocked by construction.";
  } else if (errors.length === 0) {
    // Boundary case (docs/03 §2.2): baseline produced zero hallucinations on
    // all 15 calibration claims -> deterministic mutation test on 20 quotes.
    // Top up the grounded pool from reused prior rows (re-fetch their source
    // markdown in one batch) when fresh rows contributed fewer than 20.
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
        try {
          const docs = await keenable.fetch(topUp.map((t) => t.url));
          const mdByUrl = new Map(docs.map((d) => [canonicalizeUrl(d.url), d.markdown]));
          for (const t of topUp) {
            const md = mdByUrl.get(canonicalizeUrl(t.url)) ?? "";
            if (md.length > 0) groundedPool.push({ text: t.text, markdown: md });
          }
        } catch (err) {
          console.log(`[gate-a] mutation pool top-up failed: ${err instanceof Error ? err.message : err}`);
        }
      }
    }
    mutation = mutationTest(groundedPool);
    a1Pass = mutation.pass;
    a1Note = `Mutation test on ${Math.min(20, groundedPool.length)} grounded quotes: recall ${mutation.recallPct}% (need >= 80%), false-block ${mutation.falseBlockPct}% (need <= 10%).`;
  } else {
    a1Note = "Run incomplete (provider errors) — A1 undecidable from this run.";
  }

  const a2Pass = collapseFiredCount >= 2; // >= 2 of 5 met mathematically via 3 calibration cases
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
  writeFileSync(
    join(process.cwd(), "eval", "snapshots", "gate-a-results.json"),
    JSON.stringify(out, null, 2),
  );
  console.log(JSON.stringify({ a1: out.a1.guardBlockRatePct, a2: out.a2.collapseFiredCalibration, decision }, null, 2));
}

main().catch((err) => {
  console.error("[gate-a] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
