// Two-layer leakage filter + source classification.
// Spec: docs/01-market-eval-set.md §3 (leakage), docs/02 §1.1 (source weights).
// Deterministic — applied to Keenable search results (L1) and fetched markdown (L2)
// BEFORE extraction, graph building, or the Skeptic sees anything.

/** L1 — domain / path blocklist. Applied to search-result URLs before fetch. */
export const LEAKAGE_BLOCKED_DOMAINS: string[] = [
  "asa.org.uk",
  "cap.org.uk",
  "ftc.gov",
  "snopes.com",
  "politifact.com",
  "fullfact.org",
  "factcheck.org",
  "factcheck.afp.com",
  "periksafakta.afp.com",
  "leadstories.com",
  "checkyourfact.com",
  "truthinadvertising.org",
  "nationaladvertisingdivision.org",
  "bbbprograms.org",
];

export const LEAKAGE_BLOCKED_PATH_PATTERNS: RegExp[] = [
  /afp\.com\/.*factcheck/i,
  /reuters\.com\/fact-check\//i,
  /reuters\.com\/article\/factcheck/i,
  /factcheck\.reuters\.com/i,
  /apnews\.com\/hub\/ap-fact-check/i,
  /usatoday\.com\/story\/news\/factcheck/i,
  /bbc\.com\/news\/reality_check/i,
  /bbc\.co\.uk\/news\/reality_check/i,
];

/** L2 — content patterns. A fetched document matching any is dropped whole. */
export const LEAKAGE_CONTENT_PATTERNS: RegExp[] = [
  /asa ruling/i,
  /advertising standards authority ruled/i,
  /asa upheld/i,
  /asa did not uphold/i,
  /asa banned/i,
  /banned by the asa/i,
  /breached the cap code/i,
  /ftc administrative complaint/i,
  /ftc consent order/i,
  /fact[- ]?check/i,
  /we rate this claim/i,
  /rated (mostly )?false/i,
  /rated true/i,
  /pants on fire/i,
  /four pinocchios/i,
  /verdict:\s*(false|true)/i,
  /fact-checking organization/i,
  /averitec/i,
];

export function isLeakageUrl(url: string): boolean {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  if (
    LEAKAGE_BLOCKED_DOMAINS.some(
      (d) => host === d || host.endsWith(`.${d}`),
    )
  ) {
    return true;
  }
  return LEAKAGE_BLOCKED_PATH_PATTERNS.some((re) => re.test(url));
}

export function isLeakageContent(markdown: string): boolean {
  return LEAKAGE_CONTENT_PATTERNS.some((re) => re.test(markdown));
}

/** Primary-source classification (spec 02 §1.1). Conservative default: secondary. */
const PRIMARY_HOSTS: string[] = [
  "doi.org",
  "pubmed.ncbi.nlm.nih.gov",
  "pmc.ncbi.nlm.nih.gov",
  "nature.com",
  "thelancet.com",
  "nejm.org",
  "bmj.com",
  "sciencedirect.com",
  "jamanetwork.com",
  "clinicaltrials.gov",
  "efsa.europa.eu",
  "who.int",
  "oecd.org",
  "iso.org",
  "sec.gov",
  "arxiv.org",
];

const PRIMARY_SUFFIXES: string[] = [".gov", ".gov.uk", ".edu", ".ac.uk"];

export function classifySource(url: string): "primary" | "secondary" {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "secondary";
  }
  if (PRIMARY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    return "primary";
  }
  if (
    PRIMARY_SUFFIXES.some((s) => host === s.slice(1) || host.endsWith(s)) ||
    host.endsWith("europa.eu")
  ) {
    return "primary";
  }
  return "secondary";
}

/** Source weight: primary 1.0, secondary 0.5, unfetchable 0.0. */
export function sourceWeight(
  sourceClass: "primary" | "secondary" | "unfetchable",
): number {
  if (sourceClass === "primary") return 1.0;
  if (sourceClass === "secondary") return 0.5;
  return 0.0;
}
