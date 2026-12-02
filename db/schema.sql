-- CLAIMPROOF — Neon Postgres schema v1.0 (Hari 2, 2 Des 2026)
-- Spec: docs/01-market-eval-set.md §5 (metrics), docs/03-gates.md §4 (decision log),
-- docs/02-scorer-collapse-spec.md §6 (Brier + reliability table).
-- Apply: psql "$DATABASE_URL" -f db/schema.sql
-- STATUS: schema siap; DATABASE_URL (Neon project) BELUM tersedia — blocker, lihat db/README.md.
-- Idempotent: safe to re-run (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS jobs (
  id              TEXT PRIMARY KEY,          -- e.g. job_20261202_cl01
  claim_id        TEXT NOT NULL,             -- manifest id (ASA-01 / AV-01 / CL-01)
  claim_text      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'RUNNING'
                  CHECK (status IN ('RUNNING','COMPLETED','COMPLETED_DEGRADED','FAILED')),
  stage_failed    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at     TIMESTAMPTZ
);

-- Per-stage checkpoints: pipeline survives restarts; Gate B replays from identical snapshots.
CREATE TABLE IF NOT EXISTS job_checkpoints (
  id          BIGSERIAL PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  stage       TEXT NOT NULL,                 -- decomposer | researcher | graph | skeptic | scorer | arbiter
  payload     JSONB NOT NULL,                -- stage output (assertions, sources, grounded quotes, ...)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (job_id, stage)
);

-- Frozen retrieval snapshots: same snapshot_sha256 -> deterministic replay of Tahap 2b+4.
CREATE TABLE IF NOT EXISTS retrieval_snapshots (
  id                  TEXT PRIMARY KEY,      -- snap_<claim_id>_<yyyymmdd>
  claim_id            TEXT NOT NULL,
  manifest_id         TEXT NOT NULL,         -- eval-manifest-v1.1
  manifest_sha256     TEXT NOT NULL,
  snapshot_sha256     TEXT NOT NULL,         -- sha256 over canonical source markdown
  sources             JSONB NOT NULL,        -- [{url, title, status, markdown, sha256}]
  leakage_filtered_l1 INT NOT NULL DEFAULT 0,
  leakage_filtered_l2 INT NOT NULL DEFAULT 0,
  fetched_at_utc      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per benchmark/gate run (Gate A, Gate B, calibration lock, holdout).
CREATE TABLE IF NOT EXISTS benchmark_runs (
  run_id          TEXT PRIMARY KEY,          -- e.g. gate-a-20261202
  gate            TEXT NOT NULL,             -- gate-a | gate-b | calibration | holdout
  commit_sha      TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL,
  config          JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {tau, vgr_threshold, contradiction_ratio}
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per claim inside a run. All headline metrics derive from this table.
CREATE TABLE IF NOT EXISTS benchmark_items (
  id                      BIGSERIAL PRIMARY KEY,
  run_id                  TEXT NOT NULL REFERENCES benchmark_runs(run_id) ON DELETE CASCADE,
  claim_id                TEXT NOT NULL,
  split                   TEXT NOT NULL CHECK (split IN ('calibration','holdout')),
  ground_truth            TEXT NOT NULL,     -- canonical 5-status label from manifest
  predicted_status        TEXT NOT NULL,
  confidence              NUMERIC(5,4),
  p_sup                   NUMERIC(5,4) NOT NULL,  -- P(y=Substantiated) mapping, spec 02 §6.3
  eis                     INT NOT NULL DEFAULT 0,
  raw_source_count        INT NOT NULL DEFAULT 0,
  vgr                     NUMERIC(5,4),
  hallucinated_blocked    INT NOT NULL DEFAULT 0,
  arbiter_violations      INT NOT NULL DEFAULT 0,
  leakage_filtered_l1     INT NOT NULL DEFAULT 0,
  leakage_filtered_l2     INT NOT NULL DEFAULT 0,
  unfetchable_sources     INT NOT NULL DEFAULT 0,
  latency_ms              INT,
  cost_usd                NUMERIC(10,6),
  verdict_sha256          TEXT,              -- replay determinism check
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (run_id, claim_id)
);

CREATE INDEX IF NOT EXISTS idx_items_run_split ON benchmark_items (run_id, split);
CREATE INDEX IF NOT EXISTS idx_snapshots_claim ON retrieval_snapshots (claim_id);
CREATE INDEX IF NOT EXISTS idx_checkpoints_job ON job_checkpoints (job_id);
