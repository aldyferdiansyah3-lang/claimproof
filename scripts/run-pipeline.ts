// CLI runner — full 5-stage pipeline (Hari 3).
// Usage:
//   npx tsx scripts/run-pipeline.ts --claim "<text>" [--out eval/snapshots/<name>.json]
//   npx tsx scripts/run-pipeline.ts --manifest-id CL-01 [--out ...]
//   [--skeptic none|nemotron|gemini] [--no-arbiter]
// Only calibration_split ids are allowed (holdout stays sealed, docs/03 §1).
// Prints summary only — never prints keys.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { GeminiClient } from "../src/lib/providers/gemini";
import { KeenableClient } from "../src/lib/providers/keenable";
import { NemotronSkeptic } from "../src/lib/providers/nemotron";
import {
  runClaimFull,
  type SkepticMode,
} from "../src/lib/pipeline/run-claim";

function loadEnv(): void {
  const path = join(process.cwd(), ".env.local");
  if (!existsSync(path)) throw new Error(".env.local missing");
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface ManifestItem {
  id: string;
  claim: string;
  split: string;
}

async function main(): Promise<void> {
  loadEnv();
  const manifestId = arg("--manifest-id");
  const claimArg = arg("--claim");
  let claim = claimArg ?? "";
  if (manifestId) {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
    ) as { items: ManifestItem[] };
    const item = manifest.items.find((x) => x.id === manifestId);
    if (!item) throw new Error(`manifest id not found: ${manifestId}`);
    if (item.split !== "calibration") {
      throw new Error(
        `holdout sealed: ${manifestId} is in split '${item.split}' (docs/03 §1)`,
      );
    }
    if (item.claim.startsWith("PENDING")) {
      throw new Error(`manifest id ${manifestId} is still PENDING in v1.0`);
    }
    claim = item.claim;
  }
  if (!claim) throw new Error("provide --claim \"<text>\" or --manifest-id <CAL-ID>");

  const gemini = new GeminiClient(process.env.GEMINI_API_KEY!);
  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);
  const skepticArg = (arg("--skeptic") ?? "nemotron") as SkepticMode;
  if (!["none", "nemotron", "gemini"].includes(skepticArg)) {
    throw new Error(`--skeptic must be none|nemotron|gemini, got ${skepticArg}`);
  }
  const nemotron =
    skepticArg === "nemotron"
      ? new NemotronSkeptic(process.env.NVIDIA_API_KEY!)
      : undefined;
  const result = await runClaimFull(
    claim,
    { gemini, keenable, nemotron },
    { skeptic: skepticArg, runArbiter: !process.argv.includes("--no-arbiter") },
  );

  const summary = {
    claim: result.claim,
    assertions: result.assertions.map((a) => a.text),
    status: result.status,
    confidence: result.confidence,
    pSup: result.pSup,
    eis: result.eis,
    rawSources: result.rawSourceCount,
    vgr: Number(result.vgr.toFixed(3)),
    hallucinatedBlocked: result.hallucinatedBlocked,
    arbiterViolationsBlocked: result.arbiterViolationsBlocked,
    arbiterNarrative: result.arbiter?.narrative ?? null,
    skepticMode: result.skepticMode,
    skepticFailed: result.skepticFailed,
    stageFailed: result.stageFailed,
    reasons: result.reasons,
  };
  console.log(JSON.stringify(summary, null, 2));

  const out = arg("--out");
  if (out) {
    const payload = {
      run_at_utc: new Date().toISOString(),
      manifest_id: manifestId ?? null,
      gemini_model: gemini.modelId,
      ...summary,
      perAssertion: result.perAssertion.map((r) => ({
        assertion: r.assertion?.text ?? null,
        status: r.score?.status ?? null,
        confidence: r.score?.confidence ?? null,
        eis: r.eis,
        rawSources: r.rawSourceCount,
        vgr: Number(r.vgr.toFixed(3)),
        sources: r.sources.map((s) => ({
          id: s.id,
          url: s.url,
          sourceClass: s.sourceClass,
          publishedAt: s.publishedAt,
          quotes: s.quotes,
          grounded: r.groundedBySource[s.id] ?? [],
        })),
        collapse: r.collapse,
      })),
    };
    writeFileSync(join(process.cwd(), out), JSON.stringify(payload, null, 2));
    console.log(`[run-pipeline] snapshot saved: ${out}`);
  }
}

main().catch((err) => {
  console.error("[run-pipeline] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
