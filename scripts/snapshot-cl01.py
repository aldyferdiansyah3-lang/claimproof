#!/usr/bin/env python3
"""Freeze a real Keenable snapshot for laundering case CL-01 (goldfish 8s).

Day 1 vertical slice: search + fetch real pages, apply the L1 leakage filter
(domain blocklist), save the frozen snapshot JSON. L2 content filtering and
quote extraction happen in the TS vertical-slice runner, which reads this file.

Usage: python3 scripts/snapshot-cl01.py
Output: eval/snapshots/cl-01-goldfish-8s.json
"""
import hashlib
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
sys.path.insert(0, "/home/hatch/workspace/custom-connectors/custom.keenable/bin")
spec = importlib.util.spec_from_file_location(
    "keenable",
    "/home/hatch/workspace/custom-connectors/custom.keenable/bin/keenable.py",
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

CLAIM = (
    "The average human attention span is 8 seconds, shorter than a goldfish (9 seconds)."
)
QUERY = "human attention span 8 seconds goldfish Microsoft Canada study"

# L1 domain blocklist (spec 01 §3.1) — mirrors src/lib/graph/leakage.ts.
BLOCKED_DOMAINS = [
    "asa.org.uk", "cap.org.uk", "ftc.gov", "snopes.com", "politifact.com",
    "fullfact.org", "factcheck.org", "factcheck.afp.com",
    "periksafakta.afp.com", "leadstories.com", "checkyourfact.com",
    "truthinadvertising.org", "nationaladvertisingdivision.org",
    "bbbprograms.org",
]
BLOCKED_PATHS = [
    re.compile(r"afp\.com/.*factcheck", re.I),
    re.compile(r"reuters\.com/fact-check/", re.I),
    re.compile(r"reuters\.com/article/factcheck", re.I),
    re.compile(r"factcheck\.reuters\.com", re.I),
    re.compile(r"apnews\.com/hub/ap-fact-check", re.I),
    re.compile(r"usatoday\.com/story/news/factcheck", re.I),
    re.compile(r"bbc\.com/news/reality_check", re.I),
    re.compile(r"bbc\.co\.uk/news/reality_check", re.I),
]


def is_leakage_url(url: str) -> bool:
    try:
        from urllib.parse import urlparse
        host = urlparse(url).hostname or ""
    except Exception:
        return False
    host = host.lower().removeprefix("www.")
    if any(host == d or host.endswith("." + d) for d in BLOCKED_DOMAINS):
        return True
    return any(p.search(url) for p in BLOCKED_PATHS)


def main() -> int:
    print(f"[snapshot] search: {QUERY!r}")
    res = mod.post("/search", {"query": QUERY, "max_results": 8})
    results = res.get("results", []) if isinstance(res, dict) else []
    print(f"[snapshot] search returned {len(results)} results")
    kept, l1_dropped = [], 0
    for r in results:
        url = r.get("url", "")
        if is_leakage_url(url):
            print(f"[snapshot] L1 dropped: {url}")
            l1_dropped += 1
            continue
        kept.append(r)
    urls = [r["url"] for r in kept]
    print(f"[snapshot] fetching {len(urls)} urls (L1 dropped {l1_dropped})")
    fetched = mod.post("/fetch", {"urls": urls})
    items = fetched.get("results", []) if isinstance(fetched, dict) else []
    sources = []
    for item in items:
        md = item.get("content", "") or item.get("markdown", "")
        if len(md) < 150:
            print(f"[snapshot] SKIP short/unfetchable: {item.get('url')} ({len(md)} chars)")
            sources.append({
                "url": item.get("url", ""),
                "title": item.get("title", ""),
                "status": "SOURCE_UNFETCHABLE",
                "markdown": "",
                "sha256": "",
            })
            continue
        sources.append({
            "url": item.get("url", ""),
            "title": item.get("title", ""),
            "status": "FETCHED",
            "markdown": md,
            "sha256": hashlib.sha256(md.encode("utf-8")).hexdigest(),
        })
        print(f"[snapshot] fetched {item.get('url')} ({len(md)} chars)")
    snapshot = {
        "case_id": "CL-01",
        "claim": CLAIM,
        "query": QUERY,
        "fetched_at_utc": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc).isoformat(),
        "leakage_filtered_l1_count": l1_dropped,
        "sources": sources,
    }
    out_dir = os.path.join(REPO, "eval", "snapshots")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "cl-01-goldfish-8s.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)
    print(f"[snapshot] wrote {out_path}")
    print(f"[snapshot] sources: {len(sources)} "
          f"({sum(1 for s in sources if s['status'] == 'FETCHED')} fetched, "
          f"{sum(1 for s in sources if s['status'] != 'FETCHED')} unfetchable)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
