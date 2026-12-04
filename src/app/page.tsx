// CLAIMPROOF — Marketing, Green & Health Claims Compliance Auditor.
// Day 2 skeleton: real product page + claim form (pipeline runs via CLI;
// web job runner lands Hari 3-4). Vendors named here are only the ones used
// in production: Gemini, Keenable, Nemotron (NVIDIA NIM).

"use client";

import { useState } from "react";

const MECHANISMS = [
  {
    title: "Verbatim Grounding",
    body: "Every quote the pipeline cites must appear word-for-word in the fetched source page — or it is blocked before the verdict.",
  },
  {
    title: "Echo-Chamber Collapse",
    body: "Ten articles repeating one weak root count as one independent source, not ten. Raw sources collapse to Effective Independent Sources.",
  },
  {
    title: "Deterministic Scorer",
    body: "The verdict comes from a frozen, closed-form formula over grounded evidence — zero LLM calls, bit-for-bit replayable.",
  },
];

export default function Home() {
  const [claim, setClaim] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="flex min-h-screen flex-col items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="w-full max-w-3xl px-6 py-16">
        <p className="text-sm font-semibold tracking-widest text-zinc-500 uppercase">
          CLAIMPROOF
        </p>
        <h1 className="mt-4 text-4xl font-bold leading-tight text-zinc-950 dark:text-zinc-50">
          Adversarial claim verification for marketing, green, and health
          compliance.
        </h1>
        <p className="mt-4 text-lg leading-8 text-zinc-600 dark:text-zinc-400">
          Turning raw copy into deterministic, citation-grounded audit dossiers
          before regulators do.
        </p>

        <form
          className="mt-10 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (claim.trim().length > 0) setSubmitted(true);
          }}
        >
          <label
            htmlFor="claim"
            className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
          >
            Paste an advertising claim to audit
          </label>
          <textarea
            id="claim"
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            rows={3}
            placeholder='e.g. "Our shoes are made from 100% recycled materials."'
            className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="submit"
            className="h-12 w-fit rounded-full bg-zinc-950 px-6 font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
          >
            Audit this claim
          </button>
        </form>
        {submitted && (
          <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            Day 2 build: the audit pipeline runs from the CLI while the web
            job runner is built (Hari 3–4). Your claim was received locally and
            not sent anywhere.
          </p>
        )}

        <div className="mt-14 grid gap-4 sm:grid-cols-3">
          {MECHANISMS.map((m) => (
            <article
              key={m.title}
              className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <h2 className="font-semibold text-zinc-950 dark:text-zinc-50">
                {m.title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                {m.body}
              </p>
            </article>
          ))}
        </div>

        <p className="mt-10 text-xs text-zinc-500 dark:text-zinc-500">
          Built with Gemini · Keenable · Nemotron (NVIDIA NIM). Benchmarks and
          method:{" "}
          <a href="/benchmarks" className="underline">
            /benchmarks
          </a>{" "}
          — calibration, Gate B ablation, and the sealed holdout table.
        </p>
      </main>
    </div>
  );
}
