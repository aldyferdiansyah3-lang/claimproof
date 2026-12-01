// Smoke test for the TS providers (Day 1): Nemotron Skeptic + Keenable client.
// Loads .env.local (surrogates; the runtime swaps them for real keys).
// Prints results only — never prints keys.
// Usage: npx tsx scripts/smoke-providers.ts

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { NemotronSkeptic } from "../src/lib/providers/nemotron";
import { KeenableClient } from "../src/lib/providers/keenable";

function loadEnv(): void {
  const path = join(process.cwd(), ".env.local");
  if (!existsSync(path)) throw new Error(".env.local missing — run scripts/provision-env.py");
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

async function main(): Promise<void> {
  loadEnv();
  const skeptic = new NemotronSkeptic(process.env.NVIDIA_API_KEY!);
  console.log("[smoke] Nemotron model:", skeptic.modelId);
  const attack = await skeptic.attack(
    "The average human attention span is 8 seconds, shorter than a goldfish.",
    "a Time article citing a Microsoft Canada study",
  );
  console.log("[smoke] Skeptic verdict_lean:", attack.verdictLean);
  console.log("[smoke] Skeptic weakest_node:", attack.weakestNode);
  console.log(
    "[smoke] Skeptic counter_queries:",
    attack.counterQueries.map((q) => q.query),
  );

  const keenable = new KeenableClient(process.env.KEENABLE_API_KEY!);
  const results = await keenable.search("attention span goldfish 8 seconds", 2);
  console.log(
    "[smoke] Keenable search:",
    results.map((r) => `${r.title.slice(0, 50)} | ${r.url}`),
  );
  console.log("[smoke] ALL PROVIDER SMOKE TESTS PASSED");
}

main().catch((err) => {
  console.error("[smoke] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
