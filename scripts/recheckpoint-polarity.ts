// Hari 4 — Re-checkpoint kalibrasi sesudah perbaikan polaritas v2-negasi.
// Perintah Hari 4 (build-logs/day3 §9.1): perbaiki heuristik polaritas
// SEBELUM Kalibrasi Lock, lalu re-checkpoint snapshot retrieval kalibrasi
// karena Tahap 2 berubah.
//
// Metode (dipilih atas live re-fetch): re-ekstraksi DETERMINISTIK dari
// markdown yang SUDAH tersimpan di snapshot Gerbang B — URL + markdown
// identik, hanya pengklasifikasi polaritas yang berubah. Keuntungannya:
// perubahan FSR sesudah ini 100% berasal dari perbaikan polaritas, bukan
// dari varians retrieval live (yang terbukti bergerak: CL-04 Raw 5 vs 4
// antara Hari 2 dan Gerbang A). 0 panggilan LLM, 0 panggilan search/fetch.
// Snapshot asli Gerbang B TIDAK disentuh (jejak audit utuh).
//
// Output per klaim kalibrasi: eval/snapshots/cal-retrieval-<id>.json
// (+ eval/snapshots/polarity-flips.json sebagai laporan perubahan).
// Usage: npx tsx scripts/recheckpoint-polarity.ts [--force]
//   --force: tulis ulang snapshot kalibrasi yang sudah ada.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractQuoteCandidates } from "../src/lib/pipeline/researcher";
import type { RetrievalSnapshot } from "../src/lib/pipeline/run-claim";
import type { ManifestItem } from "./gate-a-lib";

interface Flip {
  claimId: string;
  sourceId: string;
  url: string;
  from: string;
  to: string;
  text: string;
}

function loadManifest(): ManifestItem[] {
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "eval", "eval-manifest-v1.json"), "utf-8"),
  ) as { manifest_version: string; items: ManifestItem[] };
  if (manifest.manifest_version !== "1.1") {
    throw new Error("recheckpoint requires locked manifest v1.1");
  }
  return manifest.items.filter((x) => x.split === "calibration");
}

function main(): void {
  const force = process.argv.includes("--force");
  const items = loadManifest();
  const flips: Flip[] = [];
  const perClaim: Record<string, { flips: number; quotes: number }> = {};

  for (const item of items) {
    const srcPath = join(
      process.cwd(),
      "eval",
      "snapshots",
      `gate-b-retrieval-${item.id}.json`,
    );
    const dstPath = join(
      process.cwd(),
      "eval",
      "snapshots",
      `cal-retrieval-${item.id}.json`,
    );
    if (existsSync(dstPath) && !force) {
      console.log(`[recheckpoint] ${item.id}: cal snapshot exists, skipped`);
      continue;
    }
    const snap = JSON.parse(readFileSync(srcPath, "utf-8")) as RetrievalSnapshot;
    let claimFlips = 0;
    let claimQuotes = 0;

    for (const entry of snap.researchByAssertion) {
      const assertion = snap.assertions[entry.assertionIndex];
      for (const source of entry.sources) {
        if (!source.markdown || source.markdown.length < 150) continue;
        const fresh = extractQuoteCandidates(source.markdown, assertion);
        // Kunci integritas: teks kutipan HARUS identik — hanya polaritas
        // yang boleh berubah (logika seleksi tidak disentuh).
        const oldTexts = source.quotes.map((q) => q.text);
        const newTexts = fresh.map((q) => q.text);
        if (JSON.stringify(oldTexts) !== JSON.stringify(newTexts)) {
          throw new Error(
            `[recheckpoint] ${item.id} ${source.id}: quote texts changed ` +
              `(old ${oldTexts.length}, new ${newTexts.length}) — selection ` +
              `logic drifted; refusing to write`,
          );
        }
        claimQuotes += fresh.length;
        source.quotes.forEach((q, i) => {
          if (q.polarity !== fresh[i].polarity) {
            claimFlips++;
            flips.push({
              claimId: item.id,
              sourceId: source.id,
              url: source.url,
              from: q.polarity,
              to: fresh[i].polarity,
              text: q.text.slice(0, 200),
            });
          }
          q.polarity = fresh[i].polarity;
        });
      }
    }

    perClaim[item.id] = { flips: claimFlips, quotes: claimQuotes };
    const out = {
      ...snap,
      runAtUtc: new Date().toISOString(),
      derivedFrom: `gate-b-retrieval-${item.id}.json`,
      polarityFix: "v2-negation (researcher.ts classifyQuotePolarity, Hari 4)",
      flips: claimFlips,
    };
    writeFileSync(dstPath, JSON.stringify(out, null, 2));
    console.log(
      `[recheckpoint] ${item.id}: ${claimQuotes} quotes, ${claimFlips} polarity flip(s) -> cal-retrieval-${item.id}.json`,
    );
  }

  writeFileSync(
    join(process.cwd(), "eval", "snapshots", "polarity-flips.json"),
    JSON.stringify(
      {
        run_at_utc: new Date().toISOString(),
        method:
          "Deterministic re-extraction from stored Gate B snapshot markdown (same URLs + markdown, 0 LLM/search calls). Only polarity changed; quote texts asserted identical.",
        totalFlips: flips.length,
        perClaim,
        flips,
      },
      null,
      2,
    ),
  );
  const bad = flips.filter((f) => f.to !== "CONTRADICTS");
  console.log(
    JSON.stringify(
      {
        totalFlips: flips.length,
        flipsToContradicts: flips.length - bad.length,
        flipsOther: bad.length,
        perClaim,
      },
      null,
      2,
    ),
  );
}

main();
