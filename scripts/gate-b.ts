// Gerbang B — Ablasi Skeptic terkontrol (docs/03-gates.md §3).
// Protokol: semua konfigurasi diputar di atas snapshot retrieval Tahap 2
// yang IDENTIK per klaim (di-checkpoint sekali di Fase 1 sebagai JSON di
// eval/snapshots/ — pengganti Neon Postgres sementara, yang belum punya
// kredensial), sehingga varians pencarian tidak mencemari perbandingan.
//   B0: tanpa Skeptic (Tahap 1->2->2b->4->5 tanpa Tahap 3)
//   B1: dengan Skeptic Nemotron lintas-keluarga (produksi)
//   B2: Gemini-as-Skeptic (ablasi sekunder, opsional)
// FSR = klaim non-Substantiated yang (salah) diputus Substantiated /
// jumlah klaim non-Substantiated (kalibrasi: 12 dari 15).
// Arbiter dijalankan hanya pada B1 (konfigurasi produksi): FSR adalah
// metrik Tahap 4 dan Arbiter tidak dapat mengubah status/confidence
// (validator), sehingga melewatkan Arbiter di B0/B2 tidak mengubah FSR;
// metrik pelanggaran Arbiter diukur pada 15 klaim B1.
// Aturan lulus (docs/03 §3.3, ditulis sebelum data dilihat):
//   FSR0 > 0 dan Δ_rel >= 20%  -> LULUS (Skeptic sorotan utama)
//   Δ_rel < 20% (atau FSR1 >= FSR0) -> GAGAL (DEMOSI JUJUR)
//   FSR0 = 0% -> CEILING EFFECT (DEMOSI JUJUR)
// Usage: npx tsx scripts/gate-b.ts [--resume] [--phase checkpoint|ablation]
//   --resume: lewati snapshot yang sudah ada; --phase membatasi fase.
// Output: eval/snapshots/gate-b-results.json (ditulis per konfigurasi
// selesai — pelajaran Hari 2: jangan tulis hanya di akhir).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { NemotronSkeptic } from "../src/lib/providers/nemotron";
import { brierScore } from "../src/lib/graph/scorer";
import { decomposeClaim } from "../src/lib/pipeline/decomposer";
import { researchAssertion } from "../src/lib/pipeline/researcher";
import {
  runClaimFull,
  type RetrievalSnapshot,
  type SkepticMode,
} from "../src/lib/pipeline/run-claim";
import { loadEnv, type ManifestItem } from "./gate-a-lib";

const PACE_DECOMPOSER_MS = 90_000;
const PACE_GEMINI_STAGE_MS = 60_000;
const MANIFEST_SHA256 =
  "231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function snapshotPath(id: string): string {
  return join(process.cwd(), "eval", "snapshots", `gate-b-retrieval-${id}.json`);
}

function loadManifest(): ManifestItem[] {
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  if (manifest.manifest_version !== "1.1") {
    throw new Error("Gerbang B requires locked manifest v1.1");
  }
  return manifest.items.filter((x) => x.split === "calibration");
}

async function checkpoint(
  items: ManifestItem[],
  gemini: GeminiClient,
  keenable: KeenableClient,
): Promise<void> {
  for (const item of items) {
    const path = snapshotPath(item.id);
    if (existsSync(path)) {
      console.log(`[gate-b checkpoint] ${item.id}: snapshot exists, skipped`);
      continue;
    }
    console.log(`[gate-b checkpoint] ${item.id}: pacing ${PACE_DECOMPOSER_MS / 1000}s before decompose...`);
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
      `[gate-b checkpoint] ${item.id}: ${assertions.length} assertion(s), ` +
        `${researchByAssertion.length} researched, saved`,
    );
  }
}

interface ConfigRow {
  id: string;
  groundTruth: string;
  status: string;
  confidence: number | null;
  pSup: number;
  eis: number;
  rawSources: number;
  skepticFailed: boolean;
  arbiterViolationsBlocked: number;
  arbiterFallback: boolean;
}

interface ConfigResult {
  config: string;
  skeptic: SkepticMode;
  fsr: number;
  falseSubstantiated: number;
  nNonSubstantiated: number;
  accuracy: number;
  brierSup: number;
  arbiterViolationsBlockedTotal: number;
  skepticFailedClaims: number;
  rows: ConfigRow[];
}

async function runConfig(
  name: string,
  skeptic: SkepticMode,
  runArbiter: boolean,
  items: ManifestItem[],
  deps: {
    gemini: GeminiClient;
    keenable: KeenableClient;
    nemotron: NemotronSkeptic;
  },
): Promise<ConfigResult> {
  const rows: ConfigRow[] = [];
  for (const item of items) {
    const snap = JSON.parse(
      readFileSync(snapshotPath(item.id), "utf-8"),
    ) as RetrievalSnapshot;
    if (runArbiter || skeptic === "gemini") {
      await sleep(PACE_GEMINI_STAGE_MS);
    }
    const out = await runClaimFull(item.claim, deps, {
      skeptic,
      runArbiter,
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
      skepticFailed: out.skepticFailed,
      arbiterViolationsBlocked: out.arbiterViolationsBlocked,
      arbiterFallback: out.arbiter?.usedFallback ?? false,
    });
    console.log(
      `[gate-b ${name}] ${item.id}: ${out.status} (truth ${item.label}) ` +
        `conf=${out.confidence} pSup=${out.pSup.toFixed(3)} EIS=${out.eis} ` +
        `skepticFailed=${out.skepticFailed} arbViol=${out.arbiterViolationsBlocked}`,
    );
  }
  const nonSub = rows.filter((r) => r.groundTruth !== "Substantiated");
  const falseSub = rows.filter(
    (r) => r.status === "Substantiated" && r.groundTruth !== "Substantiated",
  ).length;
  const correct = rows.filter((r) => r.status === r.groundTruth).length;
  return {
    config: name,
    skeptic,
    fsr: nonSub.length > 0 ? Number((falseSub / nonSub.length).toFixed(4)) : 0,
    falseSubstantiated: falseSub,
    nNonSubstantiated: nonSub.length,
    accuracy: Number((correct / rows.length).toFixed(4)),
    brierSup: Number(
      brierScore(
        rows.map((r) => ({
          pSup: r.pSup,
          labelIsSubstantiated: r.groundTruth === "Substantiated",
        })),
      ).toFixed(4),
    ),
    arbiterViolationsBlockedTotal: rows.reduce(
      (n, r) => n + r.arbiterViolationsBlocked,
      0,
    ),
    skepticFailedClaims: rows.filter((r) => r.skepticFailed).length,
    rows,
  };
}

async function main(): Promise<void> {
  loadEnv();
  const args = process.argv.slice(2);
  const phase = args.includes("--phase")
    ? args[args.indexOf("--phase") + 1]
    : "all";
  const items = loadManifest();
  const gemini = new GeminiClient(process.env.GEMINI_API_KEY!);
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);
  const nemotron = new NemotronSkeptic(process.env.NVIDIA_API_KEY!);

  if (phase === "all" || phase === "checkpoint") {
    await checkpoint(items, gemini, keenable);
  }

  const outPath = join(process.cwd(), "eval", "snapshots", "gate-b-results.json");
  const results: Record<string, ConfigResult> = {};
  if (existsSync(outPath)) {
    try {
      const prior = JSON.parse(readFileSync(outPath, "utf-8")) as {
        configs?: Record<string, ConfigResult>;
      };
      Object.assign(results, prior.configs ?? {});
    } catch {
      // Corrupt/partial file: start fresh.
    }
  }
  const save = (decision?: string) => {
    writeFileSync(
      outPath,
      JSON.stringify(
        {
          run_at_utc: new Date().toISOString(),
          manifest_version: "1.1",
          manifest_sha256: MANIFEST_SHA256,
          gate: "B",
          method_note:
            "Ablasi terkontrol di kalibrasi n=15 di atas snapshot retrieval identik (eval/snapshots/gate-b-retrieval-<id>.json; pengganti checkpoint Neon Postgres — kredensial belum ada). FSR = false-Substantiated / klaim non-Substantiated (12). Arbiter hanya di B1; FSR metrik Tahap 4, Arbiter tidak dapat mengubah status/confidence.",
          configs: results,
          decision: decision ?? null,
        },
        null,
        2,
      ),
    );
  };

  if (phase === "all" || phase === "ablation") {
    const deps = { gemini, keenable, nemotron };
    if (!results.B0) {
      results.B0 = await runConfig("B0", "none", false, items, deps);
      save();
    } else {
      console.log("[gate-b] B0: hasil tersimpan, dilewati");
    }
    if (!results.B1) {
      results.B1 = await runConfig("B1", "nemotron", true, items, deps);
      save();
    } else {
      console.log("[gate-b] B1: hasil tersimpan, dilewati");
    }
    if (!results.B2) {
      results.B2 = await runConfig("B2", "gemini", false, items, deps);
      save();
    } else {
      console.log("[gate-b] B2: hasil tersimpan, dilewati");
    }
  }

  // Decision (docs/03 §3.3 — written before seeing the data).
  const b0 = results.B0;
  const b1 = results.B1;
  let decision = "TIDAK SAH — INCOMPLETE (B0/B1 belum lengkap)";
  let deltaRel: number | null = null;
  if (b0 && b1) {
    if (b0.fsr === 0) {
      decision =
        "CEILING EFFECT (DEMOSI JUJUR) — FSR_no-skeptic = 0%: Skeptic tetap di pipeline untuk kedalaman dossier, posisi diturunkan di write-up/video; ablasi dilaporkan jujur.";
    } else {
      deltaRel = Number((((b0.fsr - b1.fsr) / b0.fsr) * 100).toFixed(1));
      decision =
        deltaRel >= 20
          ? "LULUS — Skeptic sorotan utama (Δ_rel FSR >= 20%)."
          : "GAGAL (DEMOSI JUJUR) — Skeptic dipertahankan di pipeline, posisi diturunkan di write-up/video; ablasi dilaporkan jujur.";
    }
  }
  save(decision);
  console.log(
    JSON.stringify(
      {
        B0_FSR: b0?.fsr,
        B1_FSR: b1?.fsr,
        B2_FSR: results.B2?.fsr,
        deltaRelFsrPct: deltaRel,
        decision,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("[gate-b] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
