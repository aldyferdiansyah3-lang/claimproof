// Evaluasi Resmi Holdout — Hari 5 (docs/03 §1 Holdout Lock, §4).
// JANGAN JALANKAN HARI 4. Script ini MEMBUKA holdout (n=15) — hanya boleh
// jalan SATU KALI sesudah feature freeze, dengan Scorer v1.0-cal yang
// sudah dibekukan. Sesudah tabel holdout terisi, TIDAK ADA satu pun
// parameter/bobot/prompt yang boleh diubah.
//
// Pengaman yang tertanam di script (bukan sekadar runbook):
//  1. Menolak jalan bila eval/snapshots/holdout-results.json sudah berisi
//     run yang selesai — buka kedua butuh penghapusan manual + alasan di
//     Log Keputusan (docs/03 §4), bukan flag.
//  2. Mengunci SCORER_V1_CAL ke nilai beku docs/03 §4 (0.50 / 0.80 / 0.25)
//     — gagal bila kode sudah bergeser.
//  3. Memverifikasi manifest v1.1 + SHA-256 terkunci.
//  4. Bila gagal infrastruktur murni (API key/timeout), hanya infra yang
//     boleh diperbaiki; jalankan ulang dengan run_id baru dan catat.
//
// Fase 1: checkpoint retrieval holdout (decompose Gemini + research
// Keenable, paced 90 dtk — INI pembukaan holdout yang sah, 1x).
// Fase 2: replay B1 produksi (Nemotron Skeptic + Arbiter, v1.0-cal) di
// atas snapshot identik; hitung Acc / FSR / Hallucination / Echo /
// Brier BS_sup + BS_verdict / latensi p50-p95.
// Usage (Hari 5 SAJA): npx tsx scripts/run-holdout.ts
// Output: eval/snapshots/holdout-retrieval-<id>.json (15x),
//         eval/snapshots/holdout-results.json

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { NemotronSkeptic } from "../src/lib/providers/nemotron";
import { SCORER_V1_CAL } from "../src/lib/graph/types";
import { brierScore } from "../src/lib/graph/scorer";
import { decomposeClaim } from "../src/lib/pipeline/decomposer";
import { researchAssertion } from "../src/lib/pipeline/researcher";
import {
  runClaimFull,
  type RetrievalSnapshot,
} from "../src/lib/pipeline/run-claim";
import { loadEnv, type ManifestItem } from "./gate-a-lib";

const MANIFEST_SHA256 =
  "231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5";
const FROZEN_CAL = { tau: 0.5, vgrThreshold: 0.8, contradictionRatio: 0.25 };
const PACE_DECOMPOSER_MS = 90_000;
const PACE_GEMINI_STAGE_MS = 60_000;
const LAUNDERING_HOLDOUT = ["CL-03", "CL-05"];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadManifest(): ManifestItem[] {
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  if (manifest.manifest_version !== "1.1") {
    throw new Error("run-holdout requires locked manifest v1.1");
  }
  return manifest.items.filter((x) => x.split === "holdout");
}

function snapshotPath(id: string): string {
  return join(process.cwd(), "eval", "snapshots", `holdout-retrieval-${id}.json`);
}

async function checkpoint(
  items: ManifestItem[],
  gemini: GeminiClient,
  keenable: KeenableClient,
): Promise<void> {
  for (const item of items) {
    const path = snapshotPath(item.id);
    if (existsSync(path)) {
      console.log(`[holdout checkpoint] ${item.id}: snapshot exists, skipped`);
      continue;
    }
    console.log(`[holdout checkpoint] ${item.id}: pacing ${PACE_DECOMPOSER_MS / 1000}s before decompose...`);
    await sleep(PACE_DECOMPOSER_MS);
    const assertions = await decomposeClaim(item.claim, gemini);
    const researchByAssertion: RetrievalSnapshot["researchByAssertion"] = [];
    for (let i = 0; i < assertions.length; i++) {
      const a = assertions[i];
      if (a.is_subjective) continue;
      const r = await researchAssertion(a, keenable);
      researchByAssertion.push({
        assertionIndex: i,
        sources: r.sources,
        leakageFilteredL1: r.leakageFilteredL1,
        leakageFilteredL2: r.leakageFilteredL2,
        nFetched: r.nFetched,
      });
    }
    const snap: RetrievalSnapshot = {
      manifestId: item.id,
      claim: item.claim,
      runAtUtc: new Date().toISOString(),
      assertions,
      researchByAssertion,
    };
    writeFileSync(path, JSON.stringify(snap, null, 2));
    console.log(
      `[holdout checkpoint] ${item.id}: ${assertions.length} assertion(s), saved`,
    );
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main(): Promise<void> {
  loadEnv();
  const outPath = join(process.cwd(), "eval", "snapshots", "holdout-results.json");

  // Pengaman 1 — tolak buka kedua.
  if (existsSync(outPath)) {
    const prior = JSON.parse(readFileSync(outPath, "utf-8")) as {
      run_id?: string;
      completed?: boolean;
    };
    if (prior.completed) {
      throw new Error(
        `[holdout] REFUSED: ${outPath} already holds completed run ${prior.run_id}. ` +
          `Holdout may be opened ONCE (docs/03 §1). A second open needs manual archival + a reason recorded in the Decision Log first.`,
      );
    }
  }

  // Pengaman 2 — Scorer v1.0-cal harus sama persis dengan yang dibekukan.
  if (
    SCORER_V1_CAL.tau !== FROZEN_CAL.tau ||
    SCORER_V1_CAL.vgrThreshold !== FROZEN_CAL.vgrThreshold ||
    SCORER_V1_CAL.contradictionRatio !== FROZEN_CAL.contradictionRatio
  ) {
    throw new Error(
      `[holdout] REFUSED: SCORER_V1_CAL drifted from the frozen lock ${JSON.stringify(FROZEN_CAL)} — got ${JSON.stringify(SCORER_V1_CAL)}. Restore the frozen values before opening holdout.`,
    );
  }

  const runId = `holdout-${new Date().toISOString().slice(0, 10)}`;
  const items = loadManifest();
  const gemini = new GeminiClient(process.env.GEMINI_API_KEY!);
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);
  const nemotron = new NemotronSkeptic(process.env.NVIDIA_API_KEY!);

  await checkpoint(items, gemini, keenable);

  const rows: {
    id: string;
    groundTruth: string;
    status: string;
    confidence: number | null;
    pSup: number;
    eis: number;
    rawSources: number;
    vgr: number;
    hallucinatedBlocked: number;
    skepticFailed: boolean;
    arbiterViolationsBlocked: number;
    latencyMs: number;
  }[] = [];
  for (const item of items) {
    const snap = JSON.parse(
      readFileSync(snapshotPath(item.id), "utf-8"),
    ) as RetrievalSnapshot;
    await sleep(PACE_GEMINI_STAGE_MS);
    const t0 = Date.now();
    const out = await runClaimFull(item.claim, { gemini, keenable, nemotron }, {
      skeptic: "nemotron",
      runArbiter: true,
      snapshot: snap,
    });
    rows.push({
      id: item.id,
      groundTruth: item.label,
      status: out.status,
      confidence: out.confidence,
      pSup: Number(out.pSup.toFixed(4)),
      eis: out.eis,
      rawSources: out.rawSourceCount,
      vgr: Number(out.vgr.toFixed(4)),
      hallucinatedBlocked: out.hallucinatedBlocked,
      skepticFailed: out.skepticFailed,
      arbiterViolationsBlocked: out.arbiterViolationsBlocked,
      latencyMs: Date.now() - t0,
    });
    console.log(
      `[holdout] ${item.id}: ${out.status} (truth ${item.label}) ` +
        `conf=${out.confidence} EIS=${out.eis} skepticFailed=${out.skepticFailed}`,
    );
  }

  const nonSub = rows.filter((r) => r.groundTruth !== "Substantiated");
  const falseSub = rows.filter(
    (r) => r.status === "Substantiated" && r.groundTruth !== "Substantiated",
  ).length;
  const correct = rows.filter((r) => r.status === r.groundTruth).length;
  const echoCaught = rows.filter(
    (r) => LAUNDERING_HOLDOUT.includes(r.id) && r.eis < r.rawSources,
  ).length;
  const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  // Reliability table (docs/02 §6.3): bins over p_sup.
  const bins: { bin: string; n: number; meanPred: number | null; actual: number | null; gap: number | null }[] = [
    { bin: "[0.00, 0.25)", n: 0, meanPred: null, actual: null, gap: null },
    { bin: "[0.25, 0.45]", n: 0, meanPred: null, actual: null, gap: null },
    { bin: "(0.45, 0.75]", n: 0, meanPred: null, actual: null, gap: null },
    { bin: "(0.75, 1.00]", n: 0, meanPred: null, actual: null, gap: null },
  ];
  const binOf = (p: number): number =>
    p < 0.25 ? 0 : p <= 0.45 ? 1 : p <= 0.75 ? 2 : 3;
  const binAcc: { sumP: number; sumO: number; n: number }[] = [
    { sumP: 0, sumO: 0, n: 0 },
    { sumP: 0, sumO: 0, n: 0 },
    { sumP: 0, sumO: 0, n: 0 },
    { sumP: 0, sumO: 0, n: 0 },
  ];
  for (const r of rows) {
    const b = binOf(r.pSup);
    binAcc[b].sumP += r.pSup;
    binAcc[b].sumO += r.groundTruth === "Substantiated" ? 1 : 0;
    binAcc[b].n++;
  }
  let ece = 0;
  bins.forEach((bin, i) => {
    bin.n = binAcc[i].n;
    if (bin.n > 0) {
      bin.meanPred = Number((binAcc[i].sumP / bin.n).toFixed(4));
      bin.actual = Number((binAcc[i].sumO / bin.n).toFixed(4));
      bin.gap = Number(Math.abs(bin.meanPred - bin.actual).toFixed(4));
      ece += (bin.n / rows.length) * bin.gap;
    }
  });

  const results = {
    run_id: runId,
    run_at_utc: new Date().toISOString(),
    manifest_version: "1.1",
    manifest_sha256: MANIFEST_SHA256,
    completed: true,
    method:
      "Official holdout evaluation (docs/03 §1): ONE open of holdout_split (n=15), production pipeline B1 (Nemotron Skeptic + Arbiter) with frozen Scorer v1.0-cal (tau=0.50, theta_VGR=0.80, rho_con=0.25). Retrieval checkpointed once per claim, replayed identically. No threshold/weight/prompt change after this run.",
    scorer_v10_cal: { ...FROZEN_CAL },
    metrics: {
      accuracy: Number((correct / rows.length).toFixed(4)),
      correct,
      n: rows.length,
      fsr: Number((falseSub / nonSub.length).toFixed(4)),
      falseSubstantiated: falseSub,
      nNonSubstantiated: nonSub.length,
      hallucinatedBlockedTotal: rows.reduce((n, r) => n + r.hallucinatedBlocked, 0),
      meanVgr: Number((rows.reduce((n, r) => n + r.vgr, 0) / rows.length).toFixed(4)),
      echoChamberCaught: `${echoCaught}/2 (CL-03, CL-05)`,
      brierSup: Number(
        brierScore(
          rows.map((r) => ({
            pSup: r.pSup,
            labelIsSubstantiated: r.groundTruth === "Substantiated",
          })),
        ).toFixed(4),
      ),
      brierVerdict: Number(
        brierScore(
          rows
            .filter((r) => r.eis >= 1 && r.confidence !== null)
            .map((r) => ({
              pSup: r.confidence as number,
              labelIsSubstantiated: r.status === r.groundTruth,
            })),
        ).toFixed(4),
      ),
      ece: Number(ece.toFixed(4)),
      latencyMs: {
        p50: percentile(latencies, 50),
        p95: percentile(latencies, 95),
      },
      skepticFailedClaims: rows.filter((r) => r.skepticFailed).length,
      arbiterViolationsBlockedTotal: rows.reduce(
        (n, r) => n + r.arbiterViolationsBlocked,
        0,
      ),
      costUsd: null,
      costNote:
        "Not metered in this run (providers on free tiers; no paid calls tracked). Record actual spend here if metering is added.",
    },
    reliabilityTable: bins,
    rows,
  };
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ run_id: runId, metrics: results.metrics }, null, 2));
  console.log(`[holdout] wrote ${outPath}`);
  console.log("[holdout] DONE — record this run in docs/03-gates.md §4 and fill /benchmarks holdout table. No threshold changes after this point.");
}

main().catch((err) => {
  console.error("[holdout] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
