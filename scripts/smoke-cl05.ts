// Day 2 smoke: Keenable fetch of CL-05 secondary pages (substitution-rule check, docs/01 §2.1).
// Usage: npx tsx scripts/smoke-cl05.ts  (prints lengths only, never keys)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KeenableClient } from "../src/lib/providers/keenable";

function loadEnv(): void {
  for (const line of readFileSync(join(process.cwd(), ".env.local"), "utf-8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

async function main(): Promise<void> {
  loadEnv();
  const k = new KeenableClient(process.env.KEENABLE_API_KEY!);
  const urls = [
    "https://greenbioproducts.com/blogs/news/carry-change-forward-why-biodegradable-carry-bags-are-the-smarter-packaging-choice",
    "https://biodegradabletechsolutions.com/biodegradable-poly-bags/",
    "https://whatisgreenliving.com/biodegradable-garbage-bag/",
  ];
  const out = await k.fetch(urls);
  let ok = 0;
  for (const r of out) {
    const hasClaim = /3–6 months|3-6 months|within months/i.test(r.markdown);
    console.log(`[cl05-smoke] ${r.url.slice(0, 60)} | chars=${r.markdown.length} | claim-phrase=${hasClaim}`);
    if (r.markdown.length > 500 && hasClaim) ok++;
  }
  console.log(`[cl05-smoke] fetchable-with-claim-phrase: ${ok}/3 (need >= 2 for substitution rule)`);
  if (ok < 2) process.exit(1);
}

main().catch((err) => {
  console.error("[cl05-smoke] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
