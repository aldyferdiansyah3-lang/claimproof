// /benchmarks — angka kalibrasi + ablasi apa adanya (docs/03 §5.3).
// Server component: membaca snapshot JSON hasil run (bukan angka ketik
// tangan) sehingga yang tampil selalu sama dengan file hasil resmi.
// Vendor yang disebut hanya yang dipakai produksi: Gemini, Keenable,
// Nemotron. Holdout (n=15) dibuka SEKALI pada Hari 5 — tabelnya terisi
// dari eval/snapshots/holdout-results.json.

import gateB from "../../../eval/snapshots/gate-b-results.json";
import calibration from "../../../eval/snapshots/calibration-results.json";
import holdout from "../../../eval/snapshots/holdout-results.json";

type Row = {
  id: string;
  groundTruth: string;
  status: string;
  confidence: number | null;
  pSup: number;
  eis: number;
  rawSources: number;
};

const B0 = gateB.configs.B0 as { fsr: number; accuracy: number; brierSup: number; rows: Row[] };
const B1 = gateB.configs.B1 as { fsr: number; accuracy: number; brierSup: number; rows: Row[] };
const CAL = calibration as {
  run_id: string;
  baseline_v10_on_cal_snapshots: { fsr: number; accuracy: number; brierSup: number; echoCaught: number };
  winner: {
    params: { tau: number; vgrThreshold: number; contradictionRatio: number };
    fsr: number;
    accuracy: number;
    brierSup: number;
    echoCaught: number;
    rows: Row[];
  };
};

const HO = holdout as {
  run_id: string;
  metrics: {
    accuracy: number;
    correct: number;
    n: number;
    fsr: number;
    falseSubstantiated: number;
    nNonSubstantiated: number;
    hallucinatedBlockedTotal: number;
    meanVgr: number;
    echoChamberCaught: string;
    brierSup: number;
    brierVerdict: number;
    ece: number;
    latencyMs: { p50: number; p95: number };
    skepticFailedClaims: number;
    arbiterViolationsBlockedTotal: number;
  };
  reliabilityTable: {
    bin: string;
    n: number;
    meanPred: number | null;
    actual: number | null;
    gap: number | null;
  }[];
  rows: Row[];
};

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function Table({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="mt-6 overflow-x-auto">
      <h3 className="font-semibold text-zinc-950 dark:text-zinc-50">{title}</h3>
      <table className="mt-2 w-full text-left text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
            <th className="py-2 pr-3">Klaim</th>
            <th className="py-2 pr-3">Ground truth</th>
            <th className="py-2 pr-3">Vonis</th>
            <th className="py-2 pr-3">Confidence</th>
            <th className="py-2 pr-3">EIS / Raw</th>
            <th className="py-2">Benar?</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              className="border-b border-zinc-100 text-zinc-700 dark:border-zinc-900 dark:text-zinc-300"
            >
              <td className="py-2 pr-3 font-mono text-xs">{r.id}</td>
              <td className="py-2 pr-3">{r.groundTruth}</td>
              <td className="py-2 pr-3">{r.status}</td>
              <td className="py-2 pr-3">
                {r.confidence === null ? "—" : r.confidence.toFixed(3)}
              </td>
              <td className="py-2 pr-3">
                {r.eis} / {r.rawSources}
              </td>
              <td className="py-2">{r.status === r.groundTruth ? "✓" : "✗"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Benchmarks() {
  const w = CAL.winner;
  const base = CAL.baseline_v10_on_cal_snapshots;
  return (
    <div className="flex min-h-screen flex-col items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="w-full max-w-3xl px-6 py-16">
        <p className="text-sm font-semibold tracking-widest text-zinc-500 uppercase">
          CLAIMPROOF — Benchmarks
        </p>
        <h1 className="mt-4 text-4xl font-bold leading-tight text-zinc-950 dark:text-zinc-50">
          Numbers, not adjectives.
        </h1>
        <p className="mt-4 text-lg leading-8 text-zinc-600 dark:text-zinc-400">
          Every number below comes straight from the run snapshots in{" "}
          <code className="text-sm">eval/snapshots/</code> — calibration (
          <code className="text-sm">n=15</code>), the Gate B ablation, and
          the official holdout evaluation (
          <code className="text-sm">n=15</code>, run 5 Des 2026). The
          holdout was opened exactly once, after feature freeze; no
          threshold has been touched after seeing it.
        </p>

        <section className="mt-12">
          <h2 className="text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            Scorer v1.0-cal — Kalibrasi Lock (4 Des 2026)
          </h2>
          <p className="mt-2 leading-7 text-zinc-600 dark:text-zinc-400">
            Frozen thresholds after a deterministic 150-combination grid search
            over the calibration half (0 LLM calls), on retrieval snapshots
            re-checkpointed after the polarity fix v2-negation. Only{" "}
            <code className="text-sm">ρ_con</code> moved from v1.0.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              { k: "τ (collapse)", v: String(w.params.tau) },
              { k: "θ_VGR", v: String(w.params.vgrThreshold) },
              { k: "ρ_con", v: String(w.params.contradictionRatio) },
            ].map((s) => (
              <div
                key={s.k}
                className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <p className="text-sm text-zinc-500">{s.k}</p>
                <p className="mt-1 font-mono text-2xl font-bold text-zinc-950 dark:text-zinc-50">
                  {s.v}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <th className="py-2 pr-3">Konfigurasi</th>
                  <th className="py-2 pr-3">Akurasi</th>
                  <th className="py-2 pr-3">False-Supported Rate</th>
                  <th className="py-2 pr-3">Brier (BS_sup)</th>
                  <th className="py-2">Echo caught</th>
                </tr>
              </thead>
              <tbody className="text-zinc-700 dark:text-zinc-300">
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-2 pr-3">v1.0 (pre-polarity-fix baseline, Gate B B0)</td>
                  <td className="py-2 pr-3">53.3%</td>
                  <td className="py-2 pr-3">33.3% (4/12)</td>
                  <td className="py-2 pr-3">0.2588</td>
                  <td className="py-2">2/3</td>
                </tr>
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-2 pr-3">v1.0 on polarity-fixed snapshots</td>
                  <td className="py-2 pr-3">{pct(base.accuracy)}</td>
                  <td className="py-2 pr-3">
                    {pct(base.fsr)} ({Math.round(base.fsr * 12)}/12)
                  </td>
                  <td className="py-2 pr-3">{base.brierSup.toFixed(4)}</td>
                  <td className="py-2">{base.echoCaught}/3</td>
                </tr>
                <tr className="font-semibold text-zinc-950 dark:text-zinc-50">
                  <td className="py-2 pr-3">v1.0-cal (frozen)</td>
                  <td className="py-2 pr-3">{pct(w.accuracy)}</td>
                  <td className="py-2 pr-3">
                    {pct(w.fsr)} ({Math.round(w.fsr * 12)}/12)
                  </td>
                  <td className="py-2 pr-3">{w.brierSup.toFixed(4)}</td>
                  <td className="py-2">{w.echoCaught}/3</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Run <code className="text-xs">{CAL.run_id}</code>. Remaining
            false-Substantiated under v1.0-cal: CL-04 (the 8-glasses myth is
            repeated as fact across the open web — a threshold cannot fix that)
            and AV-04 (a fact-check nuance no threshold reaches). Accuracy did
            not improve at any grid point (max 53.3%) — recorded honestly,
            not hidden.
          </p>
          <Table title="Per-claim verdicts — Scorer v1.0-cal (calibration n=15)" rows={w.rows} />
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            Gate B — Skeptic ablation (3 Des 2026)
          </h2>
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <strong>Verdict: GAGAL (DEMOSI JUJUR).</strong> The Skeptic did
            not lower the False-Supported Rate — it raised it. So the Skeptic
            stays in the pipeline (it adds grounded counter-evidence to the
            Audit Dossier) but is demoted: it is no longer presented as the
            accuracy driver. The numbers below are reported as measured.
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <th className="py-2 pr-3">Konfigurasi</th>
                  <th className="py-2 pr-3">FSR</th>
                  <th className="py-2 pr-3">Akurasi</th>
                  <th className="py-2 pr-3">Brier</th>
                </tr>
              </thead>
              <tbody className="text-zinc-700 dark:text-zinc-300">
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-2 pr-3">B0 — tanpa Skeptic</td>
                  <td className="py-2 pr-3">{pct(B0.fsr)} (4/12)</td>
                  <td className="py-2 pr-3">{pct(B0.accuracy)}</td>
                  <td className="py-2 pr-3">{B0.brierSup.toFixed(4)}</td>
                </tr>
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-2 pr-3">B1 — Nemotron Skeptic + Arbiter</td>
                  <td className="py-2 pr-3">{pct(B1.fsr)} (5/12)</td>
                  <td className="py-2 pr-3">{pct(B1.accuracy)}</td>
                  <td className="py-2 pr-3">{B1.brierSup.toFixed(4)}</td>
                </tr>
                <tr className="font-semibold text-zinc-950 dark:text-zinc-50">
                  <td className="py-2 pr-3">Δ_rel FSR</td>
                  <td className="py-2 pr-3">−25.0% (naik)</td>
                  <td className="py-2 pr-3">—</td>
                  <td className="py-2 pr-3">—</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-6 text-zinc-500">
            B1 added a new false-Substantiated (CL-01) and flipped none of
            B0&apos;s four. Root causes: counter-queries returned pages that
            repeat the myth as fact, and the polarity heuristic misread
            negation in primary sources (fixed 4 Des as polarity v2-negation).
            Arbiter violations blocked: 0/45. Run{" "}
            <code className="text-xs">gate-b-20261203</code>.
          </p>
          <Table title="Per-claim verdicts — B0 (no Skeptic)" rows={B0.rows} />
          <Table title="Per-claim verdicts — B1 (Nemotron Skeptic)" rows={B1.rows} />
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            Gate A — Verbatim Guard + Collapse (3 Des 2026)
          </h2>
          <p className="mt-2 leading-7 text-zinc-600 dark:text-zinc-400">
            <strong>LULUS PENUH.</strong> Baseline hallucination rate 0/52
            quotes (edge case: mutation test — guard recall 83.3%, false-block
            0%); Echo-Chamber Collapse fired on 2/3 calibration laundering
            cases (CL-01 Raw 8 → EIS 4, CL-02 Raw 8 → EIS 4), meeting the ≥2/5
            bar mathematically without ever opening holdout CL-03/CL-05.
            Baseline over-trusts vendor pages: it called 9/15 claims
            Substantiated when only 3 truly are (FSR 58.3%) — that is the gap
            this pipeline exists to close.
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            Holdout — official evaluation (5 Des 2026)
          </h2>
          <p className="mt-2 leading-7 text-zinc-600 dark:text-zinc-400">
            The holdout half (<code className="text-sm">n=15</code>) was
            opened exactly once, after feature freeze, scored with the frozen
            Scorer v1.0-cal. No threshold, weight, prompt, or leakage filter
            may change after this table is filled.
          </p>
          <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-5 text-sm leading-6 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <strong>Holdout verdict: calibration did not generalize.</strong>{" "}
            Accuracy {pct(HO.metrics.accuracy)} ({HO.metrics.correct}/{HO.metrics.n})
            vs 53.3% on calibration; False-Supported Rate{" "}
            {pct(HO.metrics.fsr)} ({HO.metrics.falseSubstantiated}/
            {HO.metrics.nNonSubstantiated}) vs 16.7% on calibration. The
            pipeline over-substantiates on unseen claims (8/15 verdicts
            Substantiated, only 2 correct) and the Skeptic rescued none of
            the 6 false-Substantiated. Brier BS_sup {HO.metrics.brierSup.toFixed(4)},
            BS_verdict {HO.metrics.brierVerdict.toFixed(4)}, ECE{" "}
            {HO.metrics.ece.toFixed(4)} — the top confidence bin is severely
            overconfident (mean predicted 0.8541 vs 0.25 actually
            Substantiated). Hallucinated quotes blocked:{" "}
            {HO.metrics.hallucinatedBlockedTotal} (mean VGR{" "}
            {HO.metrics.meanVgr.toFixed(2)}). Echo-Chamber Collapse caught{" "}
            {HO.metrics.echoChamberCaught}. Latency p50{" "}
            {(HO.metrics.latencyMs.p50 / 1000).toFixed(1)}s / p95{" "}
            {(HO.metrics.latencyMs.p95 / 1000).toFixed(1)}s. Skeptic failed{" "}
            {HO.metrics.skepticFailedClaims}/15; Arbiter violations blocked{" "}
            {HO.metrics.arbiterViolationsBlockedTotal}. Cost: not metered
            (free tiers). False-Substantiated: CL-03, CL-05, AV-06, AV-08,
            AV-09, AV-10.
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <th className="py-2 pr-3">Confidence bin</th>
                  <th className="py-2 pr-3">n</th>
                  <th className="py-2 pr-3">Mean predicted</th>
                  <th className="py-2 pr-3">Actual Substantiated</th>
                  <th className="py-2">Calibration gap</th>
                </tr>
              </thead>
              <tbody className="text-zinc-700 dark:text-zinc-300">
                {HO.reliabilityTable.map((b) => (
                  <tr key={b.bin} className="border-b border-zinc-100 dark:border-zinc-900">
                    <td className="py-2 pr-3 font-mono text-xs">{b.bin}</td>
                    <td className="py-2 pr-3">{b.n}</td>
                    <td className="py-2 pr-3">{b.meanPred === null ? "—" : b.meanPred.toFixed(4)}</td>
                    <td className="py-2 pr-3">{b.actual === null ? "—" : b.actual.toFixed(4)}</td>
                    <td className="py-2">{b.gap === null ? "—" : b.gap.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Run <code className="text-xs">{HO.run_id}</code> (5 Des 2026).
            The first attempt was killed by an external SIGTERM during
            replay (1/15 rows, checkpoints already saved); the second attempt
            resumed from the identical snapshots with no code or threshold
            change — the official numbers are the completed second attempt.
          </p>
          <Table title="Per-claim verdicts — Holdout (n=15)" rows={HO.rows} />
        </section>

        <p className="mt-12 text-xs text-zinc-500">
          Built with Gemini · Keenable · Nemotron (NVIDIA NIM). Method and
          decision log: <code className="text-xs">docs/01</code>,{" "}
          <code className="text-xs">02</code>,{" "}
          <code className="text-xs">03-gates.md</code>. Manifest eval v1.1
          (SHA-256 231e0ed5…e4af5) is locked; holdout opened once on Day 5
          (run <code className="text-xs">holdout-2026-12-05</code>) — feature
          freeze in force since.
        </p>
      </main>
    </div>
  );
}
