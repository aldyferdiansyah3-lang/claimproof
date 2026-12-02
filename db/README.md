# Neon Postgres — status Hari 2 (2 Des 2026)

## Skema

`db/schema.sql` — 5 tabel, idempotent, siap diterapkan:

| Tabel | Isi |
|---|---|
| `jobs` | Status job per klaim (`RUNNING` / `COMPLETED` / `COMPLETED_DEGRADED` / `FAILED`) |
| `job_checkpoints` | Checkpoint per tahap (decomposer → arbiter), payload JSONB |
| `retrieval_snapshots` | Snapshot retrieval beku + `snapshot_sha256` untuk replay deterministik Tahap 2b+4 |
| `benchmark_runs` | Satu baris per run gerbang (`run_id`, `commit_sha`, `manifest_sha256`, config ambang) |
| `benchmark_items` | Satu baris per klaim per run — semua metrik headline (akurasi, FSR, Brier, EIS, VGR, biaya, latensi) dihitung dari tabel ini |

## Blocker

**Belum ada kredensial Neon Postgres.** Tidak ada `DATABASE_URL` di `.env.local`/`.env.example`
(selain baris komentar), tidak ada konektor Neon di `/opt/hatch/connectors/`, dan tidak ada
kredensial Neon di memori. Yang dibutuhkan: satu Neon project (free tier cukup) + `DATABASE_URL`
di `.env.local` (surrogate via vault, JANGAN tulis string koneksi asli ke repo).

## Cara menerapkan saat kredensial tersedia

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

Lalu tambahkan `DATABASE_URL` ke `.env.local` dan catat `run_id` pertama di `docs/03-gates.md` §4.
