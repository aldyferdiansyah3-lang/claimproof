# CLAIMPROOF — Adversarial Claim & Compliance Auditor

**Zyrelyx Global AI Hackathon** (Open Global Sprint, 1–7 Dec 2026) — $15,000 winner-takes-all.
**Participant:** Aldi Ferdiansyah (Devpost: masaldie71, solo). **Target submit:** 6 Dec 2026 evening; **hard deadline:** 7 Dec 2026, 12:00 WIB.

> Adversarial claim verification for marketing, green, and health compliance —
> turning raw copy into deterministic, citation-grounded audit dossiers before
> regulators do.

## What it is

Paste a pitch-deck paragraph, press release, landing-page copy, or health/green
claim. CLAIMPROOF splits it into atomic assertions, researches web evidence,
attacks the evidence adversarially across model families, scores it with a
deterministic formula, and issues an **Audit Dossier** per assertion:
status + locked confidence + verified verbatim citations + provenance graph.

## The two mechanisms a chatbot cannot replicate

1. **Verbatim Span Grounding** — every quote an agent claims is verified
   deterministically against the fetched source text (normalized substring,
   trigram fallback ≥ 0.80 with a numeric-token guard). Hallucinated quotes are
   **blocked before the Arbiter** and counted as *Hallucinated Citations Blocked*.
2. **Echo-Chamber Collapse** — sources that repeat one weak root (8-gram
   shingle Jaccard ≥ 0.50, or a shared outbound root URL) are union-find
   clustered and counted once: 6 articles echoing 1 press release =
   **Effective Independent Sources (EIS) = 1**, not 6.

## Pipeline (sequential, cross-family)

```
Input → 1. Decomposer (Gemini) → 2. Researcher (Gemini + Keenable)
      → 2b. Provenance Graph Engine (pure TypeScript, 0 LLM)
      → 3. Skeptic (Nemotron, NVIDIA NIM — non-Gemini family)
      → 4. Deterministic Epistemic Scorer (pure code, 0 LLM)
      → 5. Controlled Arbiter (Gemini, cannot override Stage 4)
      → Audit Dossier (JSON/Markdown, SHA-256 of sources)
```

## Frozen specifications (written before the first run, 1 Dec 2026)

| Doc | Contents |
|---|---|
| `docs/01-market-eval-set.md` | Single locked market (Marketing/Green/Health Claims Compliance), eval set n = 30 (15 ASA UK + 10 AVeriTeC + 5 real laundering cases), two-layer leakage filter, 15/15 calibration-holdout split, 7 reported metrics |
| `docs/02-scorer-collapse-spec.md` | Explicit scorer formula v1.0 (decision table + closed-form confidence + worked examples), Echo-Chamber Collapse spec (8-gram, τ = 0.50, union-find), Verbatim Grounding spec, calibration plan (max 3 params) |
| `docs/03-gates.md` | Gate A (end Day 2: verbatim guard ≥ 80% + collapse fires ≥ 2/5 laundering cases, else pivot to Citation Forensics) and Gate B (end Day 3: Skeptic lowers False-Supported rate ≥ 20% relative) |
| `eval/eval-manifest-v1.json` | The 30 labelled claims + splits (SHA-256 `3d8d0749…041cd79`). v1.0 locks 20 items; AVeriTeC 10 + CL-05 complete in v1.1 (Day 2, before any system run) |

## Day 1 vertical slice — real data (1 Dec 2026)

Case **CL-01** ("human attention span is 8 seconds, shorter than a goldfish"):
Keenable snapshot of 8 real pages (`eval/snapshots/cl-01-goldfish-8s.json`) →
**Raw Sources: 8 → Effective Independent Sources: 2**, VGR 7/7 = 1.00,
verdict **Unsupported** (confidence 0.55). The 5-article echo cluster (Time,
CNET, CSO, USA Today, BBC) collapses onto the shared Microsoft root URL.
Reproduce: `npx tsx scripts/vertical-slice-cl01.ts`.

## Tech

- **Next.js 16 (App Router, TypeScript) + React 19** on Vercel
- **Neon Postgres** (job checkpoints, retrieval snapshots, benchmark runs)
- **Keenable** search + full-markdown fetch · **Gemini API** (Decomposer,
  Researcher, Arbiter) · **Nemotron** (Skeptic, NVIDIA NIM)
- **Deterministic core:** `src/lib/graph/` — `verbatim.ts`, `collapse.ts`,
  `scorer.ts`, `leakage.ts` (26 unit tests, `npm test`)

## Run

```bash
npm install
python3 scripts/provision-env.py   # writes .env.local with credential surrogates (never real keys)
npm test                            # vitest: 26 tests
npx tsx scripts/smoke-providers.ts # Nemotron Skeptic + Keenable live smoke test
npm run dev
```

## Rules of this repo

- **All core code is new, written 1–7 Dec 2026** (official hackathon rule).
  No code is copied from Agentware, PR Triage, or any earlier project.
- **No vendor names that are not used** — the Skeptic is Nemotron; vendor names in the
  submission must match what actually runs (audit honesty rule).
- **Thresholds are frozen** (`docs/02` v1.0). Calibration touches at most
  3 parameters, on the calibration half only, never after seeing holdout data.
- **$0 spend** without the owner's explicit approval for that specific cost.
- **No secrets in the repo.** Keys live in Muse Secure Vault; `.env.local`
  holds surrogates only and is gitignored.
