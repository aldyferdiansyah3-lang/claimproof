// Kalibrasi Lock — Hari 4 (docs/02 §6.1–6.2, docs/03 §4).
// Grid search DETERMINISTIK (0 panggilan LLM, 0 search/fetch) atas
// maksimal 3 parameter — tau, theta_VGR, rho_con — dengan memutar ulang
// Tahap 2b + Tahap 4 (B0, tanpa Skeptic) di atas snapshot retrieval
// kalibrasi pasca-perbaikan polaritas (eval/snapshots/cal-retrieval-*).
//
// Objektif leksikografis (ditulis sebelum run):
//   1. minimalkan FSR (false-Substantiated / 12 klaim non-Substantiated)
//   2. minimalkan Brier BS_sup, lalu maksimalkan akurasi, lalu
//      maksimalkan echo-caught (kasus laundering CL-01/02/04 yang collapse)
//   3. tie-break: jarak L1 terkecil ke prior v1.0 (0.50, 0.80, 0.30)
// Pemenang dibekukan sebagai Scorer v1.0-cal (lihat akhir script).
//
// Validasi replay dulu: B0 param v1.0 di atas snapshot ASLI Gerbang B
// harus mereproduksi gate-b-results.json B0 (status persis; confidence
// dalam 1e-3 — recency memakai wall-clock, jadi drift mikro antar hari
// diharapkan dan tidak memengaruhi vonis).
// Usage: npx tsx scripts/calibrate.ts
// Output: eval/snapshots/calibration-results.json

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brierScore } from "../src/lib/graph/scorer";
import type { ScorerParams } from "../src/lib/graph/types";
import {
  runClaimFull,
  type RetrievalSnapshot,
} from "../src/lib/pipeline/run-claim";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { loadEnv, type ManifestItem } from "./gate-a-lib";

const MANIFEST_SHA256 =
  "231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5";
const PRIOR: ScorerParams = { tau: 0.5, vgrThreshold: 0.8, contradictionRatio: 0.3 };
const GRID = {
  tau: [0.35, 0.4, 0.45, 0.5, 0.55, 0.6],
  vgrThreshold: [0.7, 0.75, 0.8, 0.85, 0.9],
  contradictionRatio: [0.2, 0.25, 0.3, 0.35, 0.4],
};
const LAUNDERING_IDS = ["CL-01", "CL-02", "CL-04"];

function loadManifest(): ManifestItem[] {
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  if (manifest.manifest_version !== "1.1") {
    throw new Error("calibrate requires locked manifest v1.1");
  }
  return manifest.items.filter((x) => x.split === "calibration");
}

function loadSnapshot(prefix: string, id: string): RetrievalSnapshot {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), "eval", "snapshots", `${prefix}-${id}.json`),
      "utf-8",
    ),
  ) as RetrievalSnapshot;
}

interface ClaimRow {
  id: string;
  groundTruth: string;
  status: string;
  confidence: number | null;
  pSup: number;
  eis: number;
  rawSources: number;
}

interface ComboResult {
  params: ScorerParams;
  fsr: number;
  falseSubstantiated: number;
  accuracy: number;
  brierSup: number;
  echoCaught: number;
  l1ToPrior: number;
  rows: ClaimRow[];
}

async function replayB0(
  items: ManifestItem[],
  prefix: string,
  params: ScorerParams,
  deps: { gemini: GeminiClient; keenable: KeenableClient },
): Promise<ClaimRow[]> {
  const rows: ClaimRow[] = [];
  for (const item of items) {
    const snap = loadSnapshot(prefix, item.id);
    const out = await runClaimFull(item.claim, deps, {
      skeptic: "none",
      runArbiter: false,
      snapshot: snap,
      scorerParams: params,
    });
    rows.push({
      id: item.id,
      groundTruth: item.label,
      status: out.status,
      confidence: out.confidence,
      pSup: Number(out.pSup.toFixed(4)),
      eis: out.eis,
      rawSources: out.rawSourceCount,
    });
  }
  return rows;
}

function summarize(rows: ClaimRow[], params: ScorerParams): ComboResult {
  const nonSub = rows.filter((r) => r.groundTruth !== "Substantiated");
  const falseSub = rows.filter(
    (r) => r.status === "Substantiated" && r.groundTruth !== "Substantiated",
  ).length;
  const correct = rows.filter((r) => r.status === r.groundTruth).length;
  const echoCaught = rows.filter(
    (r) => LAUNDERING_IDS.includes(r.id) && r.eis < r.rawSources,
  ).length;
  return {
    params,
    fsr: Number((falseSub / nonSub.length).toFixed(4)),
    falseSubstantiated: falseSub,
    accuracy: Number((correct / rows.length).toFixed(4)),
    brierSup: Number(
      brierScore(
        rows.map((r) => ({
          pSup: r.pSup,
          labelIsSubstantiated: r.groundTruth === "Substantiated",
        })),
      ).toFixed(4),
    ),
    echoCaught,
    l1ToPrior:
      Math.abs(params.tau - PRIOR.tau) +
      Math.abs(params.vgrThreshold - PRIOR.vgrThreshold) +
      Math.abs(params.contradictionRatio - PRIOR.contradictionRatio),
    rows,
  };
}

/** Leksikografis: FSR ↑, Brier ↓, akurasi ↑, echo ↑, L1 ↑ (kecil menang). */
function compareCombos(a: ComboResult, b: ComboResult): number {
  if (a.fsr !== b.fsr) return a.fsr - b.fsr;
  if (a.brierSup !== b.brierSup) return a.brierSup - b.brierSup;
  if (a.accuracy !== b.accuracy) return b.accuracy - a.accuracy;
  if (a.echoCaught !== b.echoCaught) return b.echoCaught - a.echoCaught;
  return a.l1ToPrior - b.l1ToPrior;
}

async function main(): Promise<void> {
  loadEnv();
  const runId = `calibrate-${new Date().toISOString().slice(0, 10)}`;
  const items = loadManifest();
  const deps = {
    gemini: new GeminiClient(process.env.GEMINI_API_KEY ?? "unused-replay-only"),
    keenable: new KeenableClient(process.env.KEENABLE_API_KEY ?? "unused-replay-only"),
  };

  // 0. Validasi replay: v1.0 di snapshot ASLI Gerbang B == B0 tersimpan.
  const gateB = JSON.parse(
    readFileSync(
      join(process.cwd(), "eval", "snapshots", "gate-b-results.json"),
      "utf-8",
    ),
  ) as { configs: { B0: { rows: ClaimRow[] } } };
  const replayV10 = await replayB0(items, "gate-b-retrieval", PRIOR, deps);
  let statusMismatches = 0;
  let maxConfDrift = 0;
  for (const row of replayV10) {
    const saved = gateB.configs.B0.rows.find((r) => r.id === row.id)!;
    if (saved.status !== row.status) statusMismatches++;
    if (saved.confidence !== null && row.confidence !== null) {
      maxConfDrift = Math.max(maxConfDrift, Math.abs(saved.confidence - row.confidence));
    }
  }
  const replayValidation = {
    statusMismatches,
    maxConfidenceDrift: Number(maxConfDrift.toFixed(6)),
    note: "Confidence drift mikro berasal dari recency wall-clock (half-life 5 thn); vonis harus 0 mismatch.",
  };
  console.log("[calibrate] replay validation:", JSON.stringify(replayValidation));
  if (statusMismatches > 0) {
    throw new Error(`[calibrate] replay validation FAILED: ${statusMismatches} status mismatch(es) vs Gate B B0`);
  }

  // 1. Baseline baru: v1.0 di snapshot kalibrasi pasca-polaritas.
  const baselineRows = await replayB0(items, "cal-retrieval", PRIOR, deps);
  const baseline = summarize(baselineRows, PRIOR);
  console.log(
    `[calibrate] baseline v1.0 @ cal snapshots: FSR=${baseline.fsr} (${baseline.falseSubstantiated}/12) Acc=${baseline.accuracy} Brier=${baseline.brierSup} echo=${baseline.echoCaught}/3`,
  );
  console.log(
    "  false-Substantiated:",
    baseline.rows.filter((r) => r.status === "Substantiated" && r.groundTruth !== "Substantiated").map((r) => r.id).join(", ") || "none",
  );

  // 2. Grid penuh (150 kombinasi) di snapshot kalibrasi.
  const grid: ComboResult[] = [];
  for (const tau of GRID.tau) {
    for (const vgrThreshold of GRID.vgrThreshold) {
      for (const contradictionRatio of GRID.contradictionRatio) {
        const params = { tau, vgrThreshold, contradictionRatio };
        const rows = await replayB0(items, "cal-retrieval", params, deps);
        grid.push(summarize(rows, params));
      }
    }
  }
  grid.sort(compareCombos);
  const winner = grid[0];

  // 3. Determinisme: putar ulang pemenang. Vonis harus identik persis;
  // confidence boleh drift mikro (recency memakai wall-clock — lihat
  // replayValidation: drift maks 3e-5 per hari) — toleransi 1e-4.
  const winnerAgain = await replayB0(items, "cal-retrieval", winner.params, deps);
  let maxWinnerDrift = 0;
  let winnerStatusMismatch = 0;
  for (let i = 0; i < winner.rows.length; i++) {
    if (winnerAgain[i].status !== winner.rows[i].status) winnerStatusMismatch++;
    const a = winnerAgain[i].confidence;
    const b = winner.rows[i].confidence;
    if (a !== null && b !== null) {
      maxWinnerDrift = Math.max(maxWinnerDrift, Math.abs(a - b));
    }
  }
  const deterministic =
    winnerStatusMismatch === 0 && maxWinnerDrift <= 1e-4;
  console.log(
    `[calibrate] winner deterministic replay: ${deterministic} (statusMismatch=${winnerStatusMismatch}, maxConfDrift=${maxWinnerDrift.toFixed(8)})`,
  );
  if (!deterministic) {
    throw new Error("[calibrate] winner replay NOT deterministic — refusing to freeze");
  }

  console.log(
    `[calibrate] WINNER tau=${winner.params.tau} theta=${winner.params.vgrThreshold} rho=${winner.params.contradictionRatio} ` +
      `FSR=${winner.fsr} (${winner.falseSubstantiated}/12) Acc=${winner.accuracy} Brier=${winner.brierSup} echo=${winner.echoCaught}/3 L1=${winner.l1ToPrior}`,
  );
  console.log("[calibrate] top 5:");
  for (const c of grid.slice(0, 5)) {
    console.log(
      `  tau=${c.params.tau} theta=${c.params.vgrThreshold} rho=${c.params.contradictionRatio} FSR=${c.fsr} Acc=${c.accuracy} Brier=${c.brierSup} echo=${c.echoCaught} L1=${c.l1ToPrior}`,
    );
  }

  const outPath = join(process.cwd(), "eval", "snapshots", "calibration-results.json");
  const priorFile = existsSync(outPath)
    ? JSON.parse(readFileSync(outPath, "utf-8"))
    : null;
  if (priorFile?.winner) {
    console.log("[calibrate] WARNING: calibration-results.json already has a winner — refusing to overwrite a frozen lock.");
    console.log("[calibrate] existing winner:", JSON.stringify(priorFile.winner.params));
    return;
  }
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        run_id: runId,
        run_at_utc: new Date().toISOString(),
        manifest_version: "1.1",
        manifest_sha256: MANIFEST_SHA256,
        method:
          "Grid search deterministik 6x5x5=150 kombinasi (tau x theta_VGR x rho_con), replay Tahap 2b+4 B0 (tanpa Skeptic) di atas snapshot kalibrasi pasca-perbaikan polaritas v2-negasi (cal-retrieval-*). 0 panggilan LLM. Objektif leksikografis: min FSR -> min Brier -> maks akurasi -> maks echo-caught -> min jarak L1 ke prior v1.0 (0.50, 0.80, 0.30). Holdout TIDAK disentuh.",
        prior_v10: PRIOR,
        replayValidation,
        baseline_v10_on_cal_snapshots: {
          params: baseline.params,
          fsr: baseline.fsr,
          falseSubstantiated: baseline.falseSubstantiated,
          accuracy: baseline.accuracy,
          brierSup: baseline.brierSup,
          echoCaught: baseline.echoCaught,
          rows: baseline.rows,
        },
        winner: {
          params: winner.params,
          fsr: winner.fsr,
          falseSubstantiated: winner.falseSubstantiated,
          accuracy: winner.accuracy,
          brierSup: winner.brierSup,
          echoCaught: winner.echoCaught,
          l1ToPrior: winner.l1ToPrior,
          deterministicReplay: deterministic,
          deterministicReplayMaxConfDrift: Number(maxWinnerDrift.toFixed(8)),
          rows: winner.rows,
        },
        grid: grid.map((c) => ({
          params: c.params,
          fsr: c.fsr,
          falseSubstantiated: c.falseSubstantiated,
          accuracy: c.accuracy,
          brierSup: c.brierSup,
          echoCaught: c.echoCaught,
          l1ToPrior: c.l1ToPrior,
        })),
      },
      null,
      2,
    ),
  );
  console.log(`[calibrate] wrote ${outPath}`);
}

main().catch((err) => {
  console.error("[calibrate] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
