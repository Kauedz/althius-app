#!/usr/bin/env python3
"""Zero-disk Common Crawl .br CNPJ + social-links enricher (stdlib only, US$ 0).

Binary-searches Common Crawl's `cluster.idx` over HTTP Range requests to locate the exact
compressed CDX blocks covering Brazilian domains (SURT prefix `br,`), picks one HTTP 200 HTML
homepage per unique `.br` host, fetches only that homepage's exact WARC byte-range from
`data.commoncrawl.org`, validates Brazilian CNPJs (mod-11 check digits, rejecting pages with
>3 distinct root CNPJs), extracts canonical Instagram/Facebook/LinkedIn links, and upserts
verified active CNPJs into `company_enrichments` via COALESCE (never overwrites existing values).

Usage:
  python3 commoncrawl.py --dry-run --limit-hosts 200
  python3 commoncrawl.py --concurrency 4 --rps 3 --state-file /root/enrichment-state/cc-br.json
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import gzip
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

from common import (
    apply_enrichment_rows_to_postgres,
    canonicalize_url,
    extract_cnpjs_from_html,
    extract_socials_from_html,
    free_disk_pct,
)

CC_DATA_BASE = "https://data.commoncrawl.org"
CC_COLLINFO_URL = "https://index.commoncrawl.org/collinfo.json"
USER_AGENT = "Althius-Layer2/1.0 (+https://github.com/Kauedz/althius-app)"
MAX_WARC_HTML_BYTES = 256 * 1024
MAX_ROOTS_PER_PAGE = 3
RATE_LIMIT_STATUSES = {403, 429, 503}


class RateLimiter:
    """Thread-safe pacer with shared cooldown when CloudFront signals 403/429/503."""

    def __init__(self, rps: float = 3.0, *, clock=time.monotonic, sleeper=time.sleep) -> None:
        self.interval = (1.0 / rps) if rps > 0 else 0.0
        self._clock = clock
        self._sleep = sleeper
        self._lock = threading.Lock()
        self._next_at = 0.0

    def acquire(self) -> None:
        with self._lock:
            now = self._clock()
            wait = max(0.0, self._next_at - now)
            self._next_at = max(now, self._next_at) + self.interval
        if wait > 0:
            self._sleep(wait)

    def penalize(self, seconds: float) -> None:
        with self._lock:
            until = self._clock() + max(0.0, seconds)
            if until > self._next_at:
                self._next_at = until


_LIMITER = RateLimiter(3.0)


def http_get_bytes(
    url: str,
    *,
    start: int | None = None,
    end: int | None = None,
    timeout: int = 25,
    retries: int = 6,
    limiter: RateLimiter | None = None,
    urlopen_fn=urllib.request.urlopen,
    sleeper=time.sleep,
) -> bytes:
    headers = {"User-Agent": USER_AGENT}
    if start is not None and end is not None:
        headers["Range"] = f"bytes={start}-{end}"
    active_limiter = limiter if limiter is not None else _LIMITER
    for attempt in range(retries):
        active_limiter.acquire()
        req = urllib.request.Request(url, headers=headers)
        try:
            with urlopen_fn(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code in RATE_LIMIT_STATUSES and attempt + 1 < retries:
                cooldown = min(300.0, 15.0 * (2 ** attempt))
                active_limiter.penalize(cooldown)
                print(
                    f"[commoncrawl] HTTP {exc.code} rate limit; backing off {cooldown:.0f}s (attempt {attempt + 1}/{retries})",
                    file=sys.stderr,
                    flush=True,
                )
                continue
            raise
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt + 1 >= retries:
                raise
            sleeper(1.0 * (attempt + 1))
    return b""


def http_content_length(url: str, timeout: int = 20, retries: int = 6) -> int:
    for attempt in range(retries):
        _LIMITER.acquire()
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return int(resp.headers["Content-Length"])
        except urllib.error.HTTPError as exc:
            if exc.code in RATE_LIMIT_STATUSES and attempt + 1 < retries:
                cooldown = min(300.0, 15.0 * (2 ** attempt))
                _LIMITER.penalize(cooldown)
                print(
                    f"[commoncrawl] HEAD HTTP {exc.code} rate limit; backing off {cooldown:.0f}s (attempt {attempt + 1}/{retries})",
                    file=sys.stderr,
                    flush=True,
                )
                continue
            raise
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt + 1 >= retries:
                raise
            time.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch Content-Length for {url}")


def latest_crawl_id() -> str:
    data = json.loads(http_get_bytes(CC_COLLINFO_URL).decode("utf-8"))
    return str(data[0]["id"])


def find_cluster_start_offset(cluster_url: str, prefix: str) -> tuple[int, int]:
    """Binary-searches cluster.idx over HTTP Range to find the byte offset just before `prefix`."""
    total_size = http_content_length(cluster_url)
    lo, hi = 0, total_size
    window = 16 * 1024
    while hi - lo > window:
        mid = (lo + hi) // 2
        chunk = http_get_bytes(cluster_url, start=mid, end=min(total_size - 1, mid + window - 1))
        nl = chunk.find(b"\n")
        if nl == -1:
            hi = mid
            continue
        rest = chunk[nl + 1:]
        nl2 = rest.find(b"\n")
        line = (rest[:nl2] if nl2 != -1 else rest).decode("utf-8", errors="ignore")
        if not line:
            hi = mid
            continue
        if line < prefix:
            lo = mid
        else:
            hi = mid
    # Step back one window so we never miss the CDX block whose first key is < prefix but contains `prefix`.
    return max(0, lo - window), total_size


def iter_cluster_blocks(cluster_url: str, prefix: str, start_offset: int, total_size: int):
    """Yields (next_byte_offset, cdx_file, cdx_offset, cdx_length) for blocks covering `prefix`."""
    chunk_size = 512 * 1024
    pos = start_offset
    carry = b""
    entered = False
    prev_block: tuple[int, str, int, int] | None = None

    while pos < total_size:
        end = min(total_size - 1, pos + chunk_size - 1)
        data = carry + http_get_bytes(cluster_url, start=pos, end=end)
        pos = end + 1
        lines = data.split(b"\n")
        carry = lines.pop() if pos < total_size else b""

        for raw in lines:
            if not raw:
                continue
            parts = raw.decode("utf-8", errors="ignore").split("\t")
            if len(parts) < 4:
                continue
            surt_key, cdx_file, off_s, len_s = parts[0], parts[1], parts[2], parts[3]
            if not off_s.isdigit() or not len_s.isdigit():
                continue
            block = (pos - len(carry), cdx_file, int(off_s), int(len_s))

            if surt_key < prefix:
                prev_block = block
                continue

            if not entered:
                entered = True
                if prev_block is not None:
                    yield prev_block
                    prev_block = None

            if not surt_key.startswith(prefix):
                return
            yield block


def extract_homepages_from_cdx_block(cdx_gz: bytes, prefix: str, seen_hosts: set[str]) -> list[dict[str, str | int]]:
    """Decompresses one CDX block and picks at most one HTTP 200 HTML homepage per unique host."""
    text = gzip.decompress(cdx_gz).decode("utf-8", errors="ignore")
    records: list[dict[str, str | int]] = []
    for line in text.splitlines():
        if not line.startswith(prefix):
            continue
        sp1 = line.find(" ")
        if sp1 < 0:
            continue
        sp2 = line.find(" ", sp1 + 1)
        if sp2 < 0:
            continue
        try:
            meta = json.loads(line[sp2 + 1:])
        except json.JSONDecodeError:
            continue
        if str(meta.get("status", "")) != "200":
            continue
        mime = str(meta.get("mime-detected") or meta.get("mime") or "").lower()
        if "html" not in mime:
            continue
        url = str(meta.get("url") or "")
        parsed = urlparse(url)
        if parsed.path not in ("", "/", "/index.html", "/index.php") or parsed.query:
            continue
        canonical = canonicalize_url(url, "website")
        if not canonical:
            continue
        host = (urlparse(canonical).hostname or "").lower().removeprefix("www.")
        if not host or host in seen_hosts:
            continue
        fname = str(meta.get("filename") or "")
        off = int(meta.get("offset") or -1)
        length = int(meta.get("length") or 0)
        if not fname or off < 0 or length <= 0 or length > 2 * 1024 * 1024:
            continue
        seen_hosts.add(host)
        records.append({
            "host": host,
            "url": canonical,
            "filename": fname,
            "offset": off,
            "length": length,
        })
    return records


def parse_warc_html(warc_gz: bytes) -> str:
    """Extracts the HTML payload (capped at 256 KB) from a single gzipped WARC response record."""
    raw = gzip.decompress(warc_gz)
    # WARC record format: WARC headers \r\n\r\n HTTP headers \r\n\r\n HTML body
    sep1 = raw.find(b"\r\n\r\n")
    if sep1 < 0:
        return ""
    rest = raw[sep1 + 4:]
    sep2 = rest.find(b"\r\n\r\n")
    body = rest[sep2 + 4:] if sep2 >= 0 else rest
    return body[:MAX_WARC_HTML_BYTES].decode("utf-8", errors="ignore")


def process_homepage_record(rec: dict[str, str | int]) -> list[dict[str, str | float | None]]:
    """Fetches one WARC byte-range, extracts verified CNPJs (<=3 roots) + social links."""
    url = f"{CC_DATA_BASE}/{rec['filename']}"
    start = int(rec["offset"])
    end = start + int(rec["length"]) - 1
    try:
        warc_gz = http_get_bytes(url, start=start, end=end, timeout=20, retries=5)
        html = parse_warc_html(warc_gz)
    except Exception:
        return []
    if not html:
        return []

    cnpjs = extract_cnpjs_from_html(html)
    if not cnpjs:
        return []
    roots = {c[:8] for c in cnpjs}
    if len(roots) > MAX_ROOTS_PER_PAGE:
        return []

    socials = extract_socials_from_html(html)
    rows: list[dict[str, str | float | None]] = []
    for cnpj in cnpjs:
        row: dict[str, str | float | None] = {
            "cnpj": cnpj,
            "website": str(rec["url"]),
            "website_src": "commoncrawl_cnpj",
            "website_conf": 0.98,
        }
        if "instagram" in socials:
            row.update({"instagram": socials["instagram"], "instagram_src": "commoncrawl_html", "instagram_conf": 0.95})
        if "facebook" in socials:
            row.update({"facebook": socials["facebook"], "facebook_src": "commoncrawl_html", "facebook_conf": 0.95})
        if "linkedin" in socials:
            row.update({"linkedin": socials["linkedin"], "linkedin_src": "commoncrawl_html", "linkedin_conf": 0.95})
        rows.append(row)
    return rows


def main() -> None:
    global _LIMITER
    parser = argparse.ArgumentParser(description="Common Crawl .br CNPJ + social enricher")
    parser.add_argument("--crawl", help="Common Crawl ID (default: latest)")
    parser.add_argument("--surt-prefix", default="br,com,", help="SURT prefix (default: br,com,; use br, for all .br)")
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--rps", type=float, default=3.0, help="Max requests per second to data.commoncrawl.org")
    parser.add_argument("--limit-hosts", type=int, default=0, help="Stop after N unique homepages (0 = unlimited)")
    parser.add_argument("--state-file", help="Checkpoint JSON file path")
    parser.add_argument("--pg-container", default=os.environ.get("POSTGRES_CONTAINER"), required="POSTGRES_CONTAINER" not in os.environ)
    parser.add_argument("--min-disk-pct", type=float, default=18.0)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    _LIMITER = RateLimiter(args.rps)

    state: dict = {}
    if args.state_file and os.path.exists(args.state_file):
        with open(args.state_file, "r", encoding="utf-8") as fh:
            state = json.load(fh)

    crawl = args.crawl or state.get("crawl") or latest_crawl_id()
    prefix = args.surt_prefix
    cluster_url = f"{CC_DATA_BASE}/cc-index/collections/{crawl}/indexes/cluster.idx"

    if state.get("crawl") == crawl and state.get("surt_prefix") == prefix and "cluster_offset" in state:
        start_offset = int(state["cluster_offset"])
        total_size = http_content_length(cluster_url)
    else:
        start_offset, total_size = find_cluster_start_offset(cluster_url, prefix)

    print(
        f"[commoncrawl] crawl={crawl} prefix={prefix} rps={args.rps} concurrency={args.concurrency} "
        f"start_offset={start_offset}/{total_size} dry_run={args.dry_run}",
        flush=True,
    )

    stats = {
        "blocks": 0,
        "hosts_checked": 0,
        "pages_with_cnpj": 0,
        "cnpjs_extracted": 0,
        "upserted": 0,
        "ig": 0,
        "fb": 0,
        "li": 0,
    }
    seen_hosts: set[str] = set()
    pending_rows: list[dict[str, str | float | None]] = []
    last_offset = start_offset
    consecutive_block_errors = 0

    def flush_batch(next_offset: int) -> None:
        nonlocal pending_rows
        if pending_rows:
            if not args.dry_run:
                stats["upserted"] += apply_enrichment_rows_to_postgres(
                    pending_rows, pg_container=args.pg_container, segment="commoncrawl"
                )
            pending_rows = []
        if args.state_file:
            os.makedirs(os.path.dirname(os.path.abspath(args.state_file)), exist_ok=True)
            with open(args.state_file, "w", encoding="utf-8") as fh:
                json.dump({"crawl": crawl, "surt_prefix": prefix, "cluster_offset": next_offset, "stats": stats}, fh, indent=2)

    with ThreadPoolExecutor(max_workers=max(1, min(args.concurrency, 24))) as pool:
        for next_offset, cdx_file, cdx_off, cdx_len in iter_cluster_blocks(cluster_url, prefix, start_offset, total_size):
            if free_disk_pct("/") < args.min_disk_pct:
                print(f"[commoncrawl] disk free below {args.min_disk_pct}%, stopping safely", flush=True)
                flush_batch(last_offset)
                break
            cdx_url = f"{CC_DATA_BASE}/cc-index/collections/{crawl}/indexes/{cdx_file}"
            try:
                cdx_gz = http_get_bytes(cdx_url, start=cdx_off, end=cdx_off + cdx_len - 1, timeout=30)
                consecutive_block_errors = 0
                if len(seen_hosts) > 20_000:
                    seen_hosts.clear()
                recs = extract_homepages_from_cdx_block(cdx_gz, prefix, seen_hosts)
            except Exception as exc:
                consecutive_block_errors += 1
                print(f"[commoncrawl] block error {cdx_file}:{cdx_off}: {exc}", file=sys.stderr, flush=True)
                if consecutive_block_errors >= 3:
                    print("[commoncrawl] 3 consecutive block errors; stopping cleanly at last good checkpoint", file=sys.stderr, flush=True)
                    flush_batch(last_offset)
                    break
                continue

            stats["blocks"] += 1
            if args.limit_hosts > 0:
                rem = args.limit_hosts - stats["hosts_checked"]
                if rem <= 0:
                    break
                recs = recs[:rem]

            futures = [pool.submit(process_homepage_record, rec) for rec in recs]
            for fut in as_completed(futures):
                stats["hosts_checked"] += 1
                rows = fut.result()
                if rows:
                    stats["pages_with_cnpj"] += 1
                    stats["cnpjs_extracted"] += len(rows)
                    for r in rows:
                        if r.get("instagram"):
                            stats["ig"] += 1
                        if r.get("facebook"):
                            stats["fb"] += 1
                        if r.get("linkedin"):
                            stats["li"] += 1
                    pending_rows.extend(rows)

            last_offset = next_offset
            if len(pending_rows) >= 200 or stats["blocks"] % 5 == 0:
                flush_batch(last_offset)
                print(
                    f"[commoncrawl] blocks={stats['blocks']} hosts={stats['hosts_checked']} "
                    f"cnpjPages={stats['pages_with_cnpj']} cnpjs={stats['cnpjs_extracted']} "
                    f"upserted={stats['upserted']} ig={stats['ig']} fb={stats['fb']} li={stats['li']}",
                    flush=True,
                )

            if args.limit_hosts > 0 and stats["hosts_checked"] >= args.limit_hosts:
                flush_batch(last_offset)
                break

    flush_batch(last_offset)
    print(f"DONE commoncrawl: {json.dumps(stats)}", flush=True)


if __name__ == "__main__":
    main()
