// Verbatim Span Grounding — deterministic quote verification (Tahap 2b).
// Spec: docs/02-scorer-collapse-spec.md §5.
// Stage 1: normalized substring match (min 15 chars) -> GROUNDED_EXACT.
// Stage 2: trigram Jaccard >= 0.80 over candidate windows + all core numeric
//   tokens must appear intact -> GROUNDED_TRIGRAM.
// Otherwise BLOCKED_HALLUCINATED (quote never reaches the Arbiter).

import {
  normalizeText,
  charNgrams,
  jaccard,
  coreNumericTokens,
} from "./normalize";
import { SCORER_V1 } from "./types";
import type { GroundedQuote, SourceQuote } from "./types";

const MIN_QUOTE_LEN = 15;

export interface GroundingResult {
  quote: GroundedQuote;
  /** True when the quote passed Stage 1 or Stage 2. */
  grounded: boolean;
}

/** Ground one claimed quote against the full fetched markdown of its source. */
export function groundQuote(
  quote: SourceQuote,
  sourceMarkdown: string,
): GroundingResult {
  const qNorm = normalizeText(quote.text);
  const dNorm = normalizeText(sourceMarkdown);

  if (qNorm.length < MIN_QUOTE_LEN || dNorm.length === 0) {
    return {
      quote: { ...quote, status: "BLOCKED_HALLUCINATED" },
      grounded: false,
    };
  }

  // Stage 1 — normalized substring.
  const idx = dNorm.indexOf(qNorm);
  if (idx !== -1) {
    return {
      quote: {
        ...quote,
        status: "GROUNDED_EXACT",
        charStart: idx,
        charEnd: idx + qNorm.length,
      },
      grounded: true,
    };
  }

  // Stage 2 — trigram similarity over candidate windows + numeric-token guard.
  // Candidate windows are anchored on the quote's first long word (exact
  // alignment for lightly edited quotes) plus a coarse sliding scan.
  const requiredNumbers = coreNumericTokens(qNorm);
  const qTrigrams = charNgrams(qNorm, 3);
  const winLen = qNorm.length;
  const tokens = qNorm.split(" ");
  const anchor = tokens.find((t) => t.length >= 4) ?? tokens[0];
  const qOffset = qNorm.indexOf(anchor);
  const starts = new Set<number>();
  let pos = dNorm.indexOf(anchor);
  while (pos !== -1) {
    starts.add(Math.max(0, pos - qOffset));
    pos = dNorm.indexOf(anchor, pos + 1);
  }
  const step = Math.max(1, Math.floor(winLen / 10));
  for (let s = 0; s + winLen <= dNorm.length; s += step) starts.add(s);

  let bestScore = 0;
  let bestStart = -1;
  let bestSpan = "";
  for (const start of starts) {
    for (const len of [
      winLen,
      Math.floor(winLen * 0.9),
      Math.floor(winLen * 1.1),
    ]) {
      if (start + len > dNorm.length) continue;
      const window = dNorm.slice(start, start + len);
      const score = jaccard(qTrigrams, charNgrams(window, 3));
      if (score > bestScore) {
        bestScore = score;
        bestStart = start;
        bestSpan = window;
      }
      if (bestScore >= 0.99) break;
    }
    if (bestScore >= 0.99) break;
  }

  const numbersIntact =
    requiredNumbers.length === 0 ||
    requiredNumbers.every((num) => bestSpan.includes(num));

  if (
    bestScore >= SCORER_V1.trigramThreshold &&
    numbersIntact &&
    bestStart !== -1
  ) {
    return {
      quote: {
        ...quote,
        status: "GROUNDED_TRIGRAM",
        score: bestScore,
        charStart: bestStart,
        charEnd: bestStart + winLen,
        matchedSpan: bestSpan,
      },
      grounded: true,
    };
  }

  return {
    quote: { ...quote, status: "BLOCKED_HALLUCINATED" },
    grounded: false,
  };
}

/** Ground every claimed quote of a source. Returns grounded quotes + counts. */
export function groundSourceQuotes(
  quotes: SourceQuote[],
  sourceMarkdown: string,
): {
  groundedQuotes: GroundedQuote[];
  claimed: number;
  groundedCount: number;
  blockedCount: number;
} {
  const groundedQuotes = quotes.map((q) => groundQuote(q, sourceMarkdown).quote);
  const groundedCount = groundedQuotes.filter(
    (q) => q.status !== "BLOCKED_HALLUCINATED",
  ).length;
  return {
    groundedQuotes,
    claimed: quotes.length,
    groundedCount,
    blockedCount: quotes.length - groundedCount,
  };
}

/** Verbatim Grounding Rate = Q_grounded / Q_claimed (0 when nothing claimed). */
export function verbatimGroundingRate(claimed: number, grounded: number): number {
  return claimed > 0 ? grounded / claimed : 0;
}
