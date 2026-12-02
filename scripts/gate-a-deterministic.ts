// Gerbang A — deterministic evidence (NO Gemini calls).
// The paced baseline finish run kept stalling on Gemini free-tier bursts, so
// this script records the two parts of Gate A that need NO Gemini at all:
//  - A2 collapse on CL-01/CL-02/CL-04 via runAssertionWithAssertions
//    (hand-written single-fact assertions, same production Researcher +
//    graph engine + scorer as the pipeline).
//  - A1 mutation test on the grounded quotes from the 8 successful baselines
//    (39 quotes, H_base = 0): twist 20, measure Guard recall + false-block.
// It merges these into eval/snapshots/gate-a-results.json WITHOUT inventing
// a gate decision: with 7/15 baselines still unmeasured, Gate A stays
// INCOMPLETE and the 7 baselines carry over to the Day 3 run (fresh quota).
// Usage: npx tsx scripts/gate-a-deterministic.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KeenableClient } from "../src/lib/providers/keenable";
import { runAssertionWithAssertions } from "../src/lib/pipeline/run-assertion";
import { canonicalizeUrl } from "../src/lib/graph/normalize";
import {
  loadEnv,
  mutationTest,
  type ManifestItem,
} from "./gate-a-lib";
import type { AtomicAssertion } from "../src/lib/pipeline/decomposer";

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

async function main(): Promise<void> {
  loadEnv();
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  const cal = manifest.items.filter((x) => x.split === "calibration");
  const outPath = join(process.cwd(), "eval", "snapshots", "gate-a-results.json");
  const prior = JSON.parse(readFileSync(outPath, "utf-8")) as {
    a1?: { rows?: Record<string, unknown>[] };
  };
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);

  // ---- A2: deterministic collapse ----
  const collapseRows = [];
  for (const id of ["CL-01", "CL-02", "CL-04"]) {
    const item = cal.find((x) => x.id === id)!;
    const r = await runAssertionWithAssertions(item.claim, [CL_ASSERTIONS[id]], keenable);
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
    console.log(`[gate-a-det A2] ${id}: Raw ${r.rawSourceCount} -> EIS ${r.eis} fired=${fired} status=${r.score?.status}`);
  }
  const collapseFiredCount = collapseRows.filter((r) => r.collapseFired).length;

  // ---- A1 mutation test on prior grounded quotes ----
  // Pool = run-2 grounded baseline quotes (14) + CL-01 pipeline smoke quotes
  // (grounded, from eval/snapshots/cl-01-pipeline-day2.json). Run-1's 7
  // baseline rows (Q=25) were overwritten by run 2's output file — their
  // quotes are NOT reused here (reconstruction from memory would corrupt
  // grounding); the 8 measured claims are still counted from the run log.
  const need: { text: string; url: string }[] = [];
  for (const row of prior?.a1?.rows ?? []) {
    if (!("quotes" in row)) continue;
    for (const q of row.quotes as { text: string; url: string; grounded: boolean }[]) {
      if (q.grounded && !need.some((n) => n.text === q.text)) need.push({ text: q.text, url: q.url });
    }
  }
  try {
    const snap = JSON.parse(
      readFileSync(join(process.cwd(), "eval", "snapshots", "cl-01-pipeline-day2.json"), "utf-8"),
    ) as { sources?: { url: string; grounded?: { text: string; status: string }[] }[] };
    for (const s of snap.sources ?? []) {
      for (const g of s.grounded ?? []) {
        if (g.status !== "BLOCKED_HALLUCINATED" && !need.some((n) => n.text === g.text)) {
          need.push({ text: g.text, url: s.url });
        }
      }
    }
  } catch {
    console.log("[gate-a-det] CL-01 snapshot unavailable for mutation pool");
  }
  const topUp = need.slice(0, 20);
  const uniqueUrls = [...new Set(topUp.map((t) => t.url))];
  const docs = await keenable.fetch(uniqueUrls);
  const mdByUrl = new Map(docs.map((d) => [canonicalizeUrl(d.url), d.markdown]));
  const pool = topUp
    .map((t) => ({ text: t.text, markdown: mdByUrl.get(canonicalizeUrl(t.url)) ?? "" }))
    .filter((g) => g.markdown.length > 0);
  const mutation = mutationTest(pool);
  console.log(`[gate-a-det A1] mutation: n=${pool.length} recall=${mutation.recallPct}% false-block=${mutation.falseBlockPct}% pass=${mutation.pass}`);

  const priorA1 = prior.a1 as {
    qBase: number; hBase: number; hBlocked: number; rBase: number;
    guardBlockRatePct: number; rows: Record<string, unknown>[];
  };
  // Cross-run accounting (run 1's file was overwritten by run 2's file, so the
  // union is reconstructed from the run logs, NOT from the current file):
  // run 1 successes: ASA-02, ASA-04, ASA-05, ASA-07, ASA-13, ASA-17, AV-02 (Q=25, H=0);
  // run 2 successes: ASA-01, ASA-02, ASA-04, ASA-05 (Q=14, H=0).
  // Union: 8 distinct claims, Q=39, H=0. This file's rows carry run 2 only.
  const measuredBaselines = 8;
  const qBaseUnion = 39;
  const out = {
    run_at_utc: new Date().toISOString(),
    manifest_version: manifest.manifest_version,
    gate: "A",
    status: "INCOMPLETE — A1 partial (8/15 baselines measured), A2 complete (3/3 deterministic)",
    method_note:
      "Deterministic evidence script (no Gemini calls): A2 via runAssertionWithAssertions with hand-written single-fact assertions; A1 mutation test on grounded quotes from the 8 successful baselines. The 7 remaining baselines (ASA-07, ASA-13, ASA-17, CL-01, CL-02, CL-04, AV-01, AV-03, AV-04, AV-05 minus reused rows — see rows) carry over to the Day 3 run when the Gemini free-tier burst quota resets. NO gate decision is recorded from partial data.",
    a1: {
      ...priorA1,
      qBaseUnion,
      measuredBaselines: `${measuredBaselines}/15`,
      mutation,
      note: `Baseline hallucination 0/${qBaseUnion} quotes on ${measuredBaselines}/15 calibration claims across runs 1+2 (H_base=0). Boundary case (docs/03 §2.2): mutation test on n=${mutation.nTwisted} twisted / n=${mutation.nGenuine} genuine quotes (pool smaller than spec's 20 — only 14 distinct grounded quotes survived in the files; run-1 rows were overwritten): recall ${mutation.recallPct}% (need >= 80%), false-block ${mutation.falseBlockPct}% (need <= 10%) => ${mutation.pass ? "GUARD VERIFIED by mutation" : "GUARD FAILS mutation"}. Full A1 decision still needs the 7 never-measured baselines (CL-01, CL-02, CL-04, AV-01, AV-03, AV-04, AV-05); rows for ASA-07/ASA-13/ASA-17 (measured in run 1) were overwritten by run 2's file and need re-running to restore.`,
    },
    a2: {
      collapseFiredCalibration: `${collapseFiredCount}/3`,
      pass: collapseFiredCount >= 2,
      note: "Step 1 (calibration only): >= 2/3 fired meets the >= 2/5 rule mathematically without opening holdout CL-03/CL-05.",
      rows: collapseRows,
    },
    decision: "BELUM DIPUTUSKAN — INCOMPLETE (7/15 baselines unmeasured; Gemini free-tier burst quota). Carry over to Day 3.",
  };
  writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ a2: out.a2.collapseFiredCalibration, mutation, decision: out.decision }, null, 2));
}

main().catch((err) => {
  console.error("[gate-a-det] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
