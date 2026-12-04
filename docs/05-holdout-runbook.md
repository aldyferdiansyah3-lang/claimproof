# Runbook — Evaluasi Resmi Holdout (Hari 5, Sabtu 5 Des 2026)

> **Aturan keras (docs/03 §1):** holdout (`holdout_split`, n=15) dibuka
> **maksimal 1 kali**. Sesudah tabel di bawah terisi, **tidak ada satu pun**
> parameter (τ, θ_VGR, ρ_con), bobot scorer, prompt, atau filter kebocoran
> yang boleh diubah. Bila run gagal karena infrastruktur murni (API key
> kedaluwarsa, timeout jaringan), hanya infra yang diperbaiki, run diulang
> dengan `run_id` baru, dan kegagalan dicatat di Log Keputusan.

## 0. Prasyarat (cek sebelum jalan)

- [ ] Feature freeze sudah berlaku (tidak ada commit fitur sesudah run ini
      dimulai — hanya perbaikan infra bila gagal).
- [ ] `eval/snapshots/calibration-results.json` ada dan pemenangnya sama
      dengan `SCORER_V1_CAL` di `src/lib/graph/types.ts`
      (τ=0,50, θ_VGR=0,80, ρ_con=0,25). Script menolak jalan bila bergeser.
- [ ] `eval/snapshots/holdout-results.json` BELUM ada / belum `completed:
      true`. Script menolak buka kedua.
- [ ] `.env.local` berisi `GEMINI_API_KEY`, `KEENABLE_API_KEY`,
      `NVIDIA_API_KEY` (sama seperti Gerbang B).
- [ ] `git status` bersih (kecuali file hasil run ini).

## 1. Perintah

```bash
cd ~/workspace/zyrelyx/claimproof
npx tsx scripts/run-holdout.ts
```

Perkiraan durasi: ~25–40 menit (checkpoint 15 klaim × pacing 90 dtk +
replay B1 15 klaim × pacing 60 dtk). Jalankan di foreground dengan log
ke file yang tahan restart (JANGAN `/tmp`):

```bash
npx tsx scripts/run-holdout.ts 2>&1 | tee ~/workspace/zyrelyx/build-logs/holdout-day5.log
```

## 2. Yang terjadi di dalam run

1. **Fase 1 — checkpoint:** decompose (Gemini) + research (Keenable) per
   klaim holdout, disimpan ke `eval/snapshots/holdout-retrieval-<id>.json`.
   Ini SATU-SATUNYA pembukaan holdout.
2. **Fase 2 — replay B1 produksi:** Nemotron Skeptic + Arbiter, scorer
   v1.0-cal, di atas snapshot identik.
3. **Metrik** ditulis ke `eval/snapshots/holdout-results.json`:
   Acc, FSR, Hallucinated Blocked (total), mean VGR, Echo-Chamber
   CL-03/CL-05 (x/2), Brier BS_sup + BS_verdict, ECE + Reliability Table,
   latensi p50/p95, skepticFailed, Arbiter violations.

## 3. Sesudah run selesai

1. Isi baris **Evaluasi Resmi Holdout** di `docs/03-gates.md` §4
   (Acc / FSR / Hallucination / Echo / Brier / Cost / Latensi +
   `run_id` + `commit_sha`).
2. Isi tabel holdout di `src/app/benchmarks/page.tsx` dari
   `holdout-results.json` (ganti placeholder "—" per bin + ringkasan),
   lalu `npm run build` + commit + push (redeploy Vercel otomatis).
3. Verifikasi live: `https://claimproof-acme-1160.vercel.app/benchmarks`
   menampilkan angka holdout + `/api/health` → `{"status":"ok",...}`.
4. Tulis build log `~/workspace/zyrelyx/build-logs/day5-holdout.md` +
   log harian `~/memory/2026-12-05.md`.
5. **Nihil ubah ambang sesudah baris ini.** Langkah berikut: submit
   (target 6 Des malam, deadline keras 7 Des 12:00 WIB).

## 4. Bila run gagal di tengah jalan

- **Gagal infrastruktur** (429/timeout/key): perbaiki HANYA penyebab
  infra, jalankan ulang perintah yang sama — checkpoint memakai
  `--resume` implisit (snapshot yang sudah ada dilewati), `run_id` baru
  tercatat. Catat kegagalan + perbaikan di Log Keputusan.
- **Gagal karena bug kode/logika:** JANGAN perbaiki lalu diam-diam
  mengulang — itu sama dengan mengubah mesin sesudah melihat holdout.
  Hentikan, catat apa yang terjadi, dan laporkan sebagai temuan (run
  holdout yang sah sudah terlanjur dibuka; keputusan lanjut diputuskan
  bersama Boy).
- **Script menolak jalan** (`REFUSED`): baca pesannya — itu pengaman
  Holdout Lock, bukan error untuk diakali. Buka kedua butuh arsip manual
  `holdout-results.json` + alasan tertulis di Log Keputusan.
