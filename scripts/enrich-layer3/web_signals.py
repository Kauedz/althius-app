#!/usr/bin/env python3
"""Zero-cost website audience ranking (Tranco / Cloudflare Radar) + homepage tech collector.

Populates `company_web_signals` (`cnpj`, `domain`, `trafficBand`, `trafficRank`, `techs`):
- `--mode rank`: Downloads open Tranco top-1M CSV (plus optional Cloudflare Radar CSV), maps every
  enriched `website` in `company_enrichments` to its ranking band (`top10k`, `top100k`, `top1m`,
  `unranked`), merges any `tech_stack` recorded in Layer 3 JSONL (`--signals-jsonl`), and upserts
  into Postgres in batches (preserving existing `techs` when a rank-only pass has none).
- `--mode tech`: Walks `company_enrichments` websites in keyset order (`cnpj > cursor`), fetches
  each homepage with SSRF-safe `httpx`, detects the 9-tech catalog (`shopify`, `wordpress`, `wix`,
  `nuvemshop`, `rdstation`, `metaPixel`, `gtm`, `ga`, `whatsapp`), and updates `company_web_signals`.
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from typing import Any
from urllib.parse import urlparse
import urllib.request
import zipfile

HERE = str(Path(__file__).resolve().parent)
LAYER2_DIR = str(Path(__file__).resolve().parent.parent / "enrich-layer2")
for p in (HERE, LAYER2_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

from common import free_disk_pct  # noqa: E402
from domain_heuristic import (  # noqa: E402
    AdaptiveConcurrency,
    AsyncRateLimiter,
    SsrfBlockedError,
    USER_AGENT,
    detect_tech_stack,
    make_dnspython_resolver,
    safe_fetch_html,
)

TRANCO_TOP_1M_ZIP = "https://tranco-list.eu/top-1m.csv.zip"
ALLOWED_TECHS = {
    "shopify",
    "wordpress",
    "wix",
    "nuvemshop",
    "rdstation",
    "metaPixel",
    "gtm",
    "ga",
    "whatsapp",
}
MULTI_PART_TLDS = {
    "com.br", "net.br", "org.br", "gov.br", "edu.br", "adv.br", "med.br", "eng.br", "ind.br",
    "art.br", "eco.br", "emp.br", "esp.br", "far.br", "flog.br", "fnd.br", "fot.br", "fst.br",
    "g12.br", "ggf.br", "imb.br", "inf.br", "jor.br", "jus.br", "leg.br", "lel.br", "mat.br",
    "mil.br", "mp.br", "mus.br", "not.br", "ntr.br", "odo.br", "ppg.br", "pro.br", "psc.br",
    "psi.br", "qsl.br", "radio.br", "rec.br", "slg.br", "srv.br", "taxi.br", "teo.br", "tmp.br",
    "trd.br", "tur.br", "tv.br", "vet.br", "vlog.br", "wiki.br", "zlg.br", "co.uk", "com.ar",
    "com.mx", "com.pt",
}


def domain_from_url(raw: str | None) -> str | None:
    """Extracts the lower-case host (without www.) from a stored website URL."""
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if not re.match(r"^https?://", cleaned, re.IGNORECASE):
        cleaned = f"https://{cleaned}"
    try:
        host = (urlparse(cleaned).hostname or "").lower().rstrip(".")
    except ValueError:
        return None
    if host.startswith("www."):
        host = host[4:]
    return host if "." in host and len(host) <= 253 else None


def registrable_domain(host: str) -> str:
    """Reduces a subdomain (`loja.acme.com.br`) to its registrable domain (`acme.com.br`) for rank lookups."""
    parts = host.split(".")
    if len(parts) <= 2:
        return host
    last2 = ".".join(parts[-2:])
    if last2 in MULTI_PART_TLDS and len(parts) >= 3:
        return ".".join(parts[-3:])
    return last2


def classify_traffic_band(rank: int | None) -> str:
    """Maps a numeric global rank (1-based) to the fixed Descoberta `TrafficBand` enum."""
    if rank is None or rank <= 0:
        return "unranked"
    if rank <= 10_000:
        return "top10k"
    if rank <= 100_000:
        return "top100k"
    if rank <= 1_000_000:
        return "top1m"
    return "unranked"


def parse_rank_csv_lines(lines: Any, rank_map: dict[str, int]) -> int:
    """Parses `rank,domain` CSV lines (Tranco / Cloudflare Radar format) keeping the best (lowest) rank."""
    added = 0
    for row in csv.reader(lines):
        if len(row) < 2:
            continue
        raw_rank, raw_domain = row[0].strip(), row[1].strip().lower().removeprefix("www.").rstrip(".")
        if not raw_rank.isdigit() or "." not in raw_domain:
            continue
        rank = int(raw_rank)
        if rank <= 0 or rank > 1_000_000:
            continue
        prev = rank_map.get(raw_domain)
        if prev is None or rank < prev:
            rank_map[raw_domain] = rank
            added += 1
    return added


def download_tranco_ranks(url: str = TRANCO_TOP_1M_ZIP, timeout: int = 60) -> dict[str, int]:
    """Downloads Tranco's public top-1M zip in memory (zero leftover disk files) and returns {domain: rank}."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
    ranks: dict[str, int] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        for name in zf.namelist():
            if name.endswith(".csv"):
                with zf.open(name) as fh:
                    parse_rank_csv_lines(io.TextIOWrapper(fh, encoding="utf-8", errors="ignore"), ranks)
                break
    return ranks


def load_jsonl_tech_map(path: str | None) -> dict[str, list[str]]:
    """Loads previously extracted `tech_stack` lists from Layer 3 JSONL, filtered to the fixed 9-tech catalog."""
    if not path or not os.path.exists(path):
        return {}
    tech_by_cnpj: dict[str, list[str]] = {}
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            cnpj = str(rec.get("cnpj") or "").strip()
            raw_techs = rec.get("tech_stack") or []
            if not cnpj or not isinstance(raw_techs, list):
                continue
            clean = sorted({str(t) for t in raw_techs if str(t) in ALLOWED_TECHS})
            if clean:
                tech_by_cnpj[cnpj] = clean
    return tech_by_cnpj


def lookup_domain_rank(host: str, rank_map: dict[str, int]) -> int | None:
    """Checks exact host first, then registrable root domain, returning the best rank found."""
    r = rank_map.get(host)
    if r is not None:
        return r
    return rank_map.get(registrable_domain(host))


def _run_psql(pg_container: str, sql: str) -> str:
    res = subprocess.run(
        ["docker", "exec", "-i", pg_container, "sh", "-c", 'psql -v ON_ERROR_STOP=1 -F "\t" -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
        input=sql,
        text=True,
        capture_output=True,
        check=True,
    )
    return res.stdout


def upsert_web_signals_to_postgres(
    rows: list[tuple[str, str, str, int | None, list[str]]],
    *,
    pg_container: str,
) -> int:
    """Batch-upserts `(cnpj, domain, trafficBand, trafficRank, techs)` into `company_web_signals`."""
    if not rows:
        return 0
    with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="", encoding="utf-8") as tmp:
        writer = csv.writer(tmp)
        writer.writerow(["cnpj", "domain", "traffic_band", "traffic_rank", "techs_csv"])
        for cnpj, domain, band, rank, techs in rows:
            clean_techs = [t for t in techs if t in ALLOWED_TECHS]
            writer.writerow([cnpj, domain, band, "" if rank is None else rank, ",".join(clean_techs)])
        csv_path = tmp.name

    remote_csv = f"/tmp/web_signals_{os.getpid()}.csv"
    sql = f"""
    CREATE TEMP TABLE ws_stage (
      cnpj text,
      domain text,
      traffic_band text,
      traffic_rank integer,
      techs_csv text
    );
    \\copy ws_stage FROM '{remote_csv}' CSV HEADER NULL ''
    WITH upserted AS (
      INSERT INTO "company_web_signals" (
        "cnpj", "domain", "trafficBand", "trafficRank", "techs", "analyzedAt", "updatedAt"
      )
      SELECT DISTINCT ON (s.cnpj)
        s.cnpj,
        s.domain,
        s.traffic_band,
        s.traffic_rank,
        CASE WHEN COALESCE(s.techs_csv, '') = '' THEN ARRAY[]::TEXT[] ELSE string_to_array(s.techs_csv, ',') END,
        now(),
        now()
      FROM ws_stage s
      ORDER BY s.cnpj
      ON CONFLICT ("cnpj") DO UPDATE SET
        "domain" = EXCLUDED."domain",
        "trafficBand" = CASE
          WHEN EXCLUDED."trafficRank" IS NOT NULL THEN EXCLUDED."trafficBand"
          ELSE "company_web_signals"."trafficBand"
        END,
        "trafficRank" = COALESCE(EXCLUDED."trafficRank", "company_web_signals"."trafficRank"),
        "techs" = CASE
          WHEN cardinality(EXCLUDED."techs") > 0 THEN EXCLUDED."techs"
          ELSE "company_web_signals"."techs"
        END,
        "analyzedAt" = now(),
        "updatedAt" = now()
      RETURNING 1
    )
    SELECT count(*) FROM upserted;
    """
    try:
        subprocess.run(["docker", "cp", csv_path, f"{pg_container}:{remote_csv}"], check=True)
        out = _run_psql(pg_container, sql)
        nums = [line.strip() for line in out.splitlines() if line.strip().isdigit()]
        return int(nums[-1]) if nums else 0
    finally:
        subprocess.run(["docker", "exec", pg_container, "rm", "-f", remote_csv], check=False)
        if os.path.exists(csv_path):
            os.remove(csv_path)


def fetch_enriched_websites_page(pg_container: str, *, after_cnpj: str, limit: int, only_missing_tech: bool = False) -> list[tuple[str, str]]:
    safe_after = re.sub(r"[^0-9]", "", after_cnpj)
    extra = (
        ' AND NOT EXISTS (SELECT 1 FROM "company_web_signals" ws WHERE ws."cnpj" = en."cnpj" AND cardinality(ws."techs") > 0)'
        if only_missing_tech
        else ""
    )
    sql = f"""
    SELECT en."cnpj", en."website"
    FROM "company_enrichments" en
    WHERE en."cnpj" > '{safe_after}'
      AND en."website" IS NOT NULL
      AND en."website" <> ''{extra}
    ORDER BY en."cnpj" ASC
    LIMIT {int(limit)};
    """
    out = _run_psql(pg_container, sql)
    items: list[tuple[str, str]] = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 2 and parts[0].isdigit():
            items.append((parts[0], parts[1]))
    return items


def run_rank_mode(args: argparse.Namespace) -> None:
    print("[web-signals] downloading Tranco top-1M list...", flush=True)
    rank_map = download_tranco_ranks(args.tranco_url)
    if args.extra_rank_csv and os.path.exists(args.extra_rank_csv):
        with open(args.extra_rank_csv, "r", encoding="utf-8", errors="ignore") as fh:
            parse_rank_csv_lines(fh, rank_map)
    tech_map = load_jsonl_tech_map(args.signals_jsonl)
    print(f"[web-signals] loaded {len(rank_map)} ranked domains and {len(tech_map)} Layer-3 tech records", flush=True)

    after_cnpj = ""
    stats = {"scanned": 0, "upserted": 0, "top10k": 0, "top100k": 0, "top1m": 0, "unranked": 0, "with_tech": 0}
    while True:
        if free_disk_pct("/") < args.min_disk_pct:
            print(f"[web-signals] disk free below {args.min_disk_pct}%, stopping safely", flush=True)
            break
        batch_limit = args.batch_size
        if args.limit > 0:
            rem = args.limit - stats["scanned"]
            if rem <= 0:
                break
            batch_limit = min(batch_limit, rem)
        page = fetch_enriched_websites_page(args.pg_container, after_cnpj=after_cnpj, limit=batch_limit)
        if not page:
            break

        to_write: list[tuple[str, str, str, int | None, list[str]]] = []
        for cnpj, website in page:
            stats["scanned"] += 1
            host = domain_from_url(website)
            if not host:
                continue
            rank = lookup_domain_rank(host, rank_map)
            band = classify_traffic_band(rank)
            techs = tech_map.get(cnpj, [])
            stats[band] += 1
            if techs:
                stats["with_tech"] += 1
            to_write.append((cnpj, host, band, rank, techs))

        if to_write and not args.dry_run:
            stats["upserted"] += upsert_web_signals_to_postgres(to_write, pg_container=args.pg_container)
        after_cnpj = page[-1][0]
        print(
            f"[web-signals:rank] scanned={stats['scanned']} upserted={stats['upserted']} "
            f"top10k={stats['top10k']} top100k={stats['top100k']} top1m={stats['top1m']} "
            f"unranked={stats['unranked']} withTech={stats['with_tech']} cursor={after_cnpj}",
            flush=True,
        )
    print(f"DONE web-signals rank: {json.dumps(stats)}", flush=True)


async def run_tech_mode(args: argparse.Namespace) -> None:
    import httpx  # lazy import

    rank_map = download_tranco_ranks(args.tranco_url) if not args.skip_rank else {}
    state: dict[str, Any] = {}
    if args.state_file and os.path.exists(args.state_file):
        with open(args.state_file, "r", encoding="utf-8") as fh:
            state = json.load(fh)
    after_cnpj = str(state.get("after_cnpj") or "")
    stats = {"scanned": 0, "fetched": 0, "with_tech": 0, "ssrf_blocked": 0, "errors": 0, "upserted": 0}

    nameservers = [s.strip() for s in args.nameservers.split(",") if s.strip()] if args.nameservers else None
    resolver = await make_dnspython_resolver(
        nameservers=nameservers, timeout=3.0, rate_limiter=AsyncRateLimiter(args.dns_rps)
    )
    controller = AdaptiveConcurrency(initial=args.concurrency, minimum=10, maximum=80)

    limits = httpx.Limits(max_connections=120, max_keepalive_connections=60)
    async with httpx.AsyncClient(limits=limits, verify=True, http2=False) as client:
        while True:
            if free_disk_pct("/") < args.min_disk_pct:
                print(f"[web-signals:tech] disk free below {args.min_disk_pct}%, stopping safely", flush=True)
                break
            batch_limit = args.batch_size
            if args.limit > 0:
                rem = args.limit - stats["scanned"]
                if rem <= 0:
                    break
                batch_limit = min(batch_limit, rem)
            page = fetch_enriched_websites_page(
                args.pg_container, after_cnpj=after_cnpj, limit=batch_limit, only_missing_tech=True
            )
            if not page:
                break

            sem = asyncio.Semaphore(controller.current)

            async def scan_one(cnpj: str, website: str) -> tuple[str, str, str, int | None, list[str]] | None:
                host = domain_from_url(website)
                if not host:
                    return None
                async with sem:
                    try:
                        html, _ = await safe_fetch_html(
                            website, client=client, resolver=resolver, timeout=args.timeout, max_attempts=1
                        )
                    except SsrfBlockedError:
                        stats["ssrf_blocked"] += 1
                        return None
                    if not html:
                        stats["errors"] += 1
                        return None
                    stats["fetched"] += 1
                    techs = [t for t in detect_tech_stack(html) if t in ALLOWED_TECHS]
                    if techs:
                        stats["with_tech"] += 1
                    rank = lookup_domain_rank(host, rank_map) if rank_map else None
                    band = classify_traffic_band(rank)
                    return (cnpj, host, band, rank, techs)

            results = await asyncio.gather(*(scan_one(c, w) for c, w in page))
            stats["scanned"] += len(page)
            to_write = [r for r in results if r is not None]
            if to_write and not args.dry_run:
                stats["upserted"] += upsert_web_signals_to_postgres(to_write, pg_container=args.pg_container)
            after_cnpj = page[-1][0]
            if args.state_file:
                os.makedirs(os.path.dirname(os.path.abspath(args.state_file)), exist_ok=True)
                with open(args.state_file, "w", encoding="utf-8") as fh:
                    json.dump({"after_cnpj": after_cnpj, "stats": stats}, fh, indent=2)
            print(
                f"[web-signals:tech] scanned={stats['scanned']} fetched={stats['fetched']} "
                f"withTech={stats['with_tech']} upserted={stats['upserted']} ssrf={stats['ssrf_blocked']} cursor={after_cnpj}",
                flush=True,
            )
    print(f"DONE web-signals tech: {json.dumps(stats)}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Populate company_web_signals (Tranco ranks + homepage tech stack)")
    parser.add_argument("--mode", choices=("rank", "tech"), default="rank")
    parser.add_argument("--pg-container", default=os.environ.get("POSTGRES_CONTAINER", "althius-prod-postgres-1"))
    parser.add_argument("--tranco-url", default=TRANCO_TOP_1M_ZIP)
    parser.add_argument("--extra-rank-csv", help="Optional Cloudflare Radar top-1M CSV path")
    parser.add_argument("--signals-jsonl", help="Optional Layer 3 signals JSONL path to merge tech_stack")
    parser.add_argument("--concurrency", type=int, default=40)
    parser.add_argument("--dns-rps", type=float, default=200.0)
    parser.add_argument("--nameservers", default="1.1.1.1,8.8.8.8")
    parser.add_argument("--timeout", type=float, default=6.0)
    parser.add_argument("--batch-size", type=int, default=5000)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--state-file", help="Checkpoint JSON file path (tech mode)")
    parser.add_argument("--skip-rank", action="store_true", help="Skip downloading Tranco in tech mode")
    parser.add_argument("--min-disk-pct", type=float, default=15.0)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.mode == "rank":
        run_rank_mode(args)
    else:
        asyncio.run(run_tech_mode(args))


if __name__ == "__main__":
    main()
