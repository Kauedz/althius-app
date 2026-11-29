#!/usr/bin/env python3
"""Layer 3 zero-cost heuristic domain discovery + DNS/HTTP verification (httpx + dnspython).

Walks active non-MEI head offices in Postgres via keyset pagination (never OFFSET) — or claims
pending rows from `company_enrichments` via FOR UPDATE SKIP LOCKED (`--from-queue`) — generates
clean domain candidates from trade/legal names + CNAE TLD hints, filters them with async DNS
(blocking private/internal IPs for SSRF safety), fetches HTML with short timeouts (no browser),
validates the match strictly (CNPJ, Receita phone, or street CEP + city/UF + distinctive brand),
extracts social profiles + lightweight tech stack in a single visit (checking /contato or /sobre
only when needed), and upserts verified hits into `company_enrichments` via COALESCE.
"""
from __future__ import annotations

import argparse
import asyncio
from collections import deque
from dataclasses import dataclass, field
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from typing import Any, Awaitable, Callable
from urllib.parse import urljoin, urlparse

LAYER2_DIR = str(Path(__file__).resolve().parent.parent / "enrich-layer2")
if LAYER2_DIR not in sys.path:
    sys.path.insert(0, LAYER2_DIR)

from common import (  # noqa: E402
    GENERIC_BRAND_TOKENS,
    GENERIC_SOCIAL_HANDLES,
    SKIP_HOST_RE,
    apply_enrichment_rows_to_postgres,
    canonicalize_url,
    distinctive_tokens,
    extract_cnpjs_from_html,
    extract_socials_from_html,
    fold_text,
    free_disk_pct,
    normalize_br_phone,
    normalize_cep,
)
from osm_enrich import CEP_STOP_TOKENS, is_street_cep  # noqa: E402

USER_AGENT = "Althius-Layer3/1.0 (+https://github.com/Kauedz/althius-app)"
MAX_HTML_BYTES = 256 * 1024
MAX_ROOTS_PER_PAGE = 3
MAX_REDIRECT_HOPS = 3
MAX_SUBPAGES = 2
DEFAULT_TIMEOUT_S = 6.0
DEFAULT_MAX_ATTEMPTS = 2
CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")

LEGAL_SUFFIX_TOKENS = {
    "ltda", "me", "epp", "eireli", "sa", "ss", "slu", "ei", "cia", "limitada", "sociedade",
    "simples", "unipessoal", "microempresa", "empresarial", "anonima", "cooperativa",
    "participacoes", "empreendimentos", "comercio", "servicos", "industria", "importacao",
    "exportacao", "representacoes", "representacao", "distribuicao", "distribuidora",
    "de", "da", "do", "das", "dos", "e", "em", "na", "no", "para", "por", "com",
}

CNAE_TLD_HINTS: tuple[tuple[tuple[str, ...], str], ...] = (
    (("6911",), "adv.br"),
    (("8630", "8610", "8621", "8622"), "med.br"),
    (("7112", "7119"), "eng.br"),
    (("8511", "8512", "8513", "8520", "8531", "8532", "8533", "8541", "8599"), "edu.br"),
)

EXTRA_SOCIAL_PATTERNS: dict[str, re.Pattern[str]] = {
    "x": re.compile(r"https?://(?:www\.)?(?:x\.com|twitter\.com)/([A-Za-z0-9_]{2,30})(?:/|\b)", re.IGNORECASE),
    "youtube": re.compile(r"https?://(?:www\.)?youtube\.com/(@[A-Za-z0-9._-]{2,60}|channel/[A-Za-z0-9_-]{8,40}|c/[A-Za-z0-9._-]{2,60})", re.IGNORECASE),
    "tiktok": re.compile(r"https?://(?:www\.)?tiktok\.com/@([A-Za-z0-9._]{2,40})(?:/|\b)", re.IGNORECASE),
    "whatsapp": re.compile(r"https?://(?:wa\.me/(\d{10,15})|api\.whatsapp\.com/send\?[^\"'<>]*phone=(\d{10,15}))", re.IGNORECASE),
}

TECH_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("shopify", re.compile(r"cdn\.shopify\.com|Shopify\.theme|myshopify\.com", re.IGNORECASE)),
    ("wordpress", re.compile(r"/wp-content/|/wp-includes/|content=[\"']WordPress", re.IGNORECASE)),
    ("wix", re.compile(r"static\.wixstatic\.com|wix-warmup-data|X-Wix-", re.IGNORECASE)),
    ("nuvemshop", re.compile(r"d26lpennugtm8s\.cloudfront\.net|tiendanube|nuvemshop\.com\.br|LS\.store", re.IGNORECASE)),
    ("rdstation", re.compile(r"d335luupugsy2\.cloudfront\.net|rdstation\.com\.br|rd-station", re.IGNORECASE)),
    ("metaPixel", re.compile(r"connect\.facebook\.net/[^\"']*/fbevents\.js|fbq\(\s*[\"']init[\"']", re.IGNORECASE)),
    ("gtm", re.compile(r"googletagmanager\.com/gtm\.js\?id=GTM-|GTM-[A-Z0-9]{5,}", re.IGNORECASE)),
    ("ga", re.compile(r"googletagmanager\.com/gtag/js\?id=G-|google-analytics\.com/analytics\.js|gtag\(\s*[\"']config[\"']", re.IGNORECASE)),
    ("whatsapp", re.compile(r"wa\.me/\d{10,15}|api\.whatsapp\.com/send", re.IGNORECASE)),
)

HREF_RE = re.compile(r"""href\s*=\s*["']([^"'#]+)["']""", re.IGNORECASE)
TITLE_OR_H1_RE = re.compile(r"<(?:title|h1)\b[^>]*>(.*?)</(?:title|h1)>", re.IGNORECASE | re.DOTALL)
TAG_STRIP_RE = re.compile(r"<[^>]+>")
PHONE_CANDIDATE_RE = re.compile(r"(?:\+?55\s*)?(?:\(?0?\d{2}\)?[\s.\-]*)?\d{4,5}[\s.\-]?\d{4}")
CONTACT_PATH_RE = re.compile(r"(?:contato|contact|fale[-_]?conosco|sobre|quem[-_]?somos|about|empresa|institucional)", re.IGNORECASE)
PARKED_PAGE_RE = re.compile(
    r"(domain\s+is\s+for\s+sale|buy\s+this\s+domain|este\s+dom[ií]nio\s+est[aá]\s+[aà]\s+venda|"
    r"sedoparking|hugedomains|godaddy\.com/domainsearch|parkingcrew|registro\.br/tecnologia)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class CompanyRecord:
    cnpj: str
    root: str
    trade_name: str
    legal_name: str
    main_cnae: str
    phone: str
    postal_code: str
    city_name: str
    state: str
    size: str = ""


@dataclass
class ValidationResult:
    confidence: float
    rule: str  # "cnpj" | "phone" | "cep_city_name"


@dataclass
class InspectionOutcome:
    status: str  # "accepted" | "low_confidence" | "no_domain_found" | "error"
    domain: str | None = None
    website: str | None = None
    validation: ValidationResult | None = None
    socials: dict[str, str] = field(default_factory=dict)
    extra_socials: dict[str, str] = field(default_factory=dict)
    tech_stack: list[str] = field(default_factory=list)
    candidates_tested: int = 0
    dns_valid: int = 0
    http_ok: int = 0
    ssrf_blocked: int = 0
    http_errors: int = 0
    avg_latency_s: float = 0.0


def is_public_ip(raw_ip: str) -> bool:
    """Returns True only for globally routable public IPv4/IPv6 addresses (SSRF guard)."""
    try:
        addr = ipaddress.ip_address(raw_ip.strip())
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    if isinstance(addr, ipaddress.IPv4Address) and addr in CGNAT_NET:
        return False
    return bool(
        addr.is_global
        and not addr.is_private
        and not addr.is_loopback
        and not addr.is_link_local
        and not addr.is_multicast
        and not addr.is_reserved
        and not addr.is_unspecified
    )


def _clean_name_tokens(raw: str | None) -> list[str]:
    folded = fold_text(raw)
    if not folded:
        return []
    out: list[str] = []
    for tok in folded.split():
        if tok.isdigit() or len(tok) < 2:
            continue
        if tok in LEGAL_SUFFIX_TOKENS:
            continue
        out.append(tok)
    return out


def _is_valid_slug(slug: str, city_tokens: set[str]) -> bool:
    bare = slug.replace("-", "")
    if len(bare) < 4 or len(slug) > 40 or not bare[0].isalnum():
        return False
    parts = [p for p in slug.split("-") if p]
    if not parts:
        return False
    # Reject single generic/city-only labels such as "padaria.com.br" or "saopaulo.com.br"
    if len(parts) == 1 and (parts[0] in GENERIC_BRAND_TOKENS or parts[0] in CEP_STOP_TOKENS or parts[0] in city_tokens):
        return False
    if all(p in GENERIC_BRAND_TOKENS or p in CEP_STOP_TOKENS or p in city_tokens for p in parts):
        return False
    return True


def _cnae_tlds(main_cnae: str) -> list[str]:
    code = re.sub(r"\D", "", main_cnae or "")
    tlds: list[str] = []
    for prefixes, tld in CNAE_TLD_HINTS:
        if any(code.startswith(p) for p in prefixes):
            tlds.append(tld)
    if len(code) >= 2 and 10 <= int(code[:2]) <= 33:
        tlds.append("ind.br")
    return tlds


def generate_domain_candidates(company: CompanyRecord, *, max_candidates: int = 6) -> list[str]:
    """Generates clean, ranked candidate domains from trade/legal names + CNAE TLD hints."""
    city_tokens = distinctive_tokens(company.city_name)
    slugs: list[str] = []
    seen_slugs: set[str] = set()

    def add_from_tokens(used_tokens: list[str], sep: str) -> None:
        if not any(
            t not in GENERIC_BRAND_TOKENS and t not in CEP_STOP_TOKENS and t not in city_tokens
            for t in used_tokens
        ):
            return
        slug = re.sub(r"-{2,}", "-", sep.join(used_tokens)).strip("-")
        if slug not in seen_slugs and _is_valid_slug(slug, city_tokens):
            seen_slugs.add(slug)
            slugs.append(slug)

    for source_name in (company.trade_name, company.legal_name):
        tokens = _clean_name_tokens(source_name)
        if not tokens:
            continue
        add_from_tokens(tokens[:3], "")
        if len(tokens) >= 2:
            add_from_tokens(tokens[:2], "")
            add_from_tokens(tokens[:2], "-")

    if not slugs:
        return []

    tlds = ["com.br", "com", *_cnae_tlds(company.main_cnae)]
    candidates: list[str] = []
    seen_domains: set[str] = set()
    # Rank primary slug across TLDs first, then secondary slugs on .com.br / .com
    for tld in tlds:
        dom = f"{slugs[0]}.{tld}"
        if dom not in seen_domains and not SKIP_HOST_RE.search(dom):
            seen_domains.add(dom)
            candidates.append(dom)
        if len(candidates) >= max_candidates:
            return candidates

    for slug in slugs[1:]:
        for tld in ("com.br", "com"):
            dom = f"{slug}.{tld}"
            if dom not in seen_domains and not SKIP_HOST_RE.search(dom):
                seen_domains.add(dom)
                candidates.append(dom)
            if len(candidates) >= max_candidates:
                return candidates
    return candidates


def detect_tech_stack(html: str) -> list[str]:
    """Lightweight regex detector for common SMB website technologies (zero external deps)."""
    if not html:
        return []
    return [name for name, pattern in TECH_PATTERNS if pattern.search(html)]


def extract_extra_socials(html: str) -> dict[str, str]:
    """Extracts secondary channels (X, YouTube, TikTok, WhatsApp) in the same HTML pass."""
    normalized = html.replace("\\/", "/")
    out: dict[str, str] = {}
    for kind, pattern in EXTRA_SOCIAL_PATTERNS.items():
        for m in pattern.finditer(normalized):
            if kind == "whatsapp":
                digits = m.group(1) or m.group(2) or ""
                if len(digits) >= 10:
                    out["whatsapp"] = f"https://wa.me/{digits}"
                    break
            elif kind == "x":
                handle = m.group(1)
                if handle.lower() not in GENERIC_SOCIAL_HANDLES:
                    out["x"] = f"https://x.com/{handle}"
                    break
            elif kind == "youtube":
                out["youtube"] = f"https://www.youtube.com/{m.group(1)}"
                break
            elif kind == "tiktok":
                handle = m.group(1)
                if handle.lower() not in GENERIC_SOCIAL_HANDLES:
                    out["tiktok"] = f"https://www.tiktok.com/@{handle}"
                    break
    return out


def _extract_html_phones(html: str) -> set[str]:
    found: set[str] = set()
    for m in PHONE_CANDIDATE_RE.finditer(html):
        norm = normalize_br_phone(m.group(0))
        if norm:
            found.add(norm)
    return found


def _cep_found_in_html(html: str, cep8: str) -> bool:
    if not is_street_cep(cep8):
        return False
    formatted = f"{cep8[:5]}-{cep8[5:]}"
    if formatted in html:
        return True
    return bool(re.search(rf"(?<!\d){re.escape(cep8[:5])}[\s.\-]?{re.escape(cep8[5:])}(?!\d)", html))


def validate_domain_match(company: CompanyRecord, html: str) -> ValidationResult | None:
    """
    Strictly validates that the fetched HTML actually belongs to `company`:
    1. Exact 14-digit CNPJ or matching 8-digit root in valid HTML CNPJs (<= 3 distinct roots) -> 0.98
    2. Receita phone (10-11 digits) present in HTML -> 0.95
    3. Valid street CEP (not *000) + city/UF + distinctive brand tokens in HTML -> 0.85
    Otherwise returns None (`low_confidence`, never stored as a confirmed website).
    """
    if not html or PARKED_PAGE_RE.search(html[:8_192]):
        return None

    cnpjs = extract_cnpjs_from_html(html)
    distinct_roots = {c[:8] for c in cnpjs}
    if len(distinct_roots) > MAX_ROOTS_PER_PAGE:
        # Directory / aggregator page listing many companies
        return None

    # Rule 1: CNPJ or 8-digit root match
    if company.cnpj in cnpjs or (company.root and company.root in distinct_roots):
        return ValidationResult(confidence=0.98, rule="cnpj")

    # Rule 2: Receita phone match
    company_phone = normalize_br_phone(company.phone)
    if company_phone and company_phone in _extract_html_phones(html):
        return ValidationResult(confidence=0.95, rule="phone")

    # Rule 3: Street CEP + city/UF + distinctive brand
    cep8 = normalize_cep(company.postal_code)
    if cep8 and _cep_found_in_html(html, cep8):
        plain_text = TAG_STRIP_RE.sub(" ", html)
        page_fold = fold_text(plain_text)
        city_fold = fold_text(company.city_name)
        state_lower = (company.state or "").strip().lower()
        city_ok = bool(city_fold and len(city_fold) >= 3 and city_fold in page_fold)
        uf_marker_ok = bool(
            state_lower and re.search(rf"[-/,]\s*{re.escape(state_lower)}(?:$|\W)", plain_text.lower())
        )
        if not (city_ok if city_fold else uf_marker_ok):
            return None

        city_tokens = distinctive_tokens(company.city_name)
        brand_tokens = (
            distinctive_tokens(company.trade_name) | distinctive_tokens(company.legal_name)
        ) - city_tokens - CEP_STOP_TOKENS
        if not brand_tokens:
            return None

        headings = " ".join(TAG_STRIP_RE.sub(" ", m.group(1)) for m in TITLE_OR_H1_RE.finditer(html))
        page_tokens = set(fold_text(headings).split()) | set(page_fold.split())
        overlap = brand_tokens & page_tokens
        if len(overlap) >= 2:
            return ValidationResult(confidence=0.85, rule="cep_city_name")

        # Single distinctive brand token (>= 6 chars) accepted only if full folded brand appears in title/h1
        headings_fold = fold_text(headings)
        for name in (company.trade_name, company.legal_name):
            nf = fold_text(name)
            if len(nf) >= 6 and nf in headings_fold and overlap == brand_tokens:
                return ValidationResult(confidence=0.85, rule="cep_city_name")

    return None


def pick_contact_subpages(base_url: str, html: str, *, limit: int = MAX_SUBPAGES) -> list[str]:
    """Selects up to `limit` same-host contact/about URLs from the homepage, falling back to /contato and /sobre."""
    parsed_base = urlparse(base_url)
    base_host = (parsed_base.hostname or "").lower()
    picked: list[str] = []
    seen: set[str] = {base_url.rstrip("/")}

    for m in HREF_RE.finditer(html):
        href = m.group(1).strip()
        if not href or href.startswith(("mailto:", "tel:", "javascript:")):
            continue
        if not CONTACT_PATH_RE.search(href):
            continue
        resolved = urljoin(base_url, href)
        p = urlparse(resolved)
        if p.scheme not in ("http", "https") or (p.hostname or "").lower() != base_host:
            continue
        clean = f"{p.scheme}://{p.hostname}{p.path}".rstrip("/")
        if clean not in seen:
            seen.add(clean)
            picked.append(clean)
        if len(picked) >= limit:
            return picked

    for fallback_path in ("/contato", "/sobre"):
        if len(picked) >= limit:
            break
        clean = f"{parsed_base.scheme}://{base_host}{fallback_path}"
        if clean not in seen:
            seen.add(clean)
            picked.append(clean)
    return picked


class AsyncRateLimiter:
    """Async pacer for DNS queries so the host resolver is never saturated."""

    def __init__(self, rps: float) -> None:
        self.interval = (1.0 / rps) if rps > 0 else 0.0
        self._lock = asyncio.Lock()
        self._next_at = 0.0

    async def acquire(self) -> None:
        if self.interval <= 0:
            return
        async with self._lock:
            now = time.monotonic()
            wait = max(0.0, self._next_at - now)
            self._next_at = max(now, self._next_at) + self.interval
        if wait > 0:
            await asyncio.sleep(wait)


class AdaptiveConcurrency:
    """Adjusts active worker concurrency based on rolling error rate and latency."""

    def __init__(self, initial: int = 50, *, minimum: int = 10, maximum: int = 80, window: int = 100) -> None:
        self.minimum = max(1, minimum)
        self.maximum = max(self.minimum, maximum)
        self.current = max(self.minimum, min(self.maximum, initial))
        self._samples: deque[tuple[bool, float]] = deque(maxlen=window)

    def record(self, *, errored: bool, latency_s: float) -> int:
        self._samples.append((errored, latency_s))
        if len(self._samples) < self._samples.maxlen:
            return self.current
        err_rate = sum(1 for e, _ in self._samples if e) / len(self._samples)
        avg_lat = sum(lat for _, lat in self._samples) / len(self._samples)
        if err_rate > 0.25 or avg_lat > 3.5:
            self.current = max(self.minimum, int(self.current * 0.75))
            self._samples.clear()
        elif err_rate < 0.08 and avg_lat < 1.5 and self.current < self.maximum:
            self.current = min(self.maximum, self.current + 5)
            self._samples.clear()
        return self.current


class SsrfBlockedError(RuntimeError):
    """Raised when a hostname or redirect target resolves to a non-public IP."""


DnsResolverFn = Callable[[str], Awaitable[list[str]]]


async def make_dnspython_resolver(
    *,
    nameservers: list[str] | None = None,
    timeout: float = 3.0,
    rate_limiter: AsyncRateLimiter | None = None,
) -> DnsResolverFn:
    """Creates an async dnspython A/AAAA resolver with pacing and short timeout."""
    import dns.asyncresolver  # lazy import so offline unit tests need zero external packages

    resolver = dns.asyncresolver.Resolver(configure=not bool(nameservers))
    if nameservers:
        resolver.nameservers = nameservers
    resolver.lifetime = timeout
    resolver.timeout = timeout

    async def resolve(host: str) -> list[str]:
        if rate_limiter is not None:
            await rate_limiter.acquire()
        ips: list[str] = []
        for rdtype in ("A", "AAAA"):
            try:
                ans = await resolver.resolve(host, rdtype, lifetime=timeout)
                ips.extend(rdata.to_text() for rdata in ans)
                if ips:
                    break
            except Exception:
                continue
        return ips

    return resolve


async def resolve_public_ips(host: str, resolver: DnsResolverFn) -> list[str]:
    """Resolves `host` and enforces that every returned IP is globally routable (SSRF guard)."""
    clean_host = host.strip().lower().rstrip(".")
    if not clean_host or clean_host in ("localhost", "ip6-localhost") or clean_host.endswith(".local"):
        raise SsrfBlockedError(f"blocked local host: {host}")
    try:
        ipaddress.ip_address(clean_host)
        if not is_public_ip(clean_host):
            raise SsrfBlockedError(f"blocked IP literal: {host}")
        return [clean_host]
    except ValueError:
        pass

    ips = await resolver(clean_host)
    if not ips:
        return []
    for ip in ips:
        if not is_public_ip(ip):
            raise SsrfBlockedError(f"blocked private IP {ip} for {clean_host}")
    return ips


async def safe_fetch_html(
    url: str,
    *,
    client: Any,
    resolver: DnsResolverFn,
    timeout: float = DEFAULT_TIMEOUT_S,
    max_attempts: int = DEFAULT_MAX_ATTEMPTS,
) -> tuple[str | None, str]:
    """
    Fetches HTML over HTTP/HTTPS with manual redirect validation against SSRF on every hop,
    short per-request timeouts, bounded body size (256 KiB), and at most `max_attempts` tries.
    Returns `(html_text, final_url)` or `(None, url)`.
    """
    current_url = url
    for attempt in range(max(1, max_attempts)):
        try:
            hops = 0
            hop_url = current_url
            while hops <= MAX_REDIRECT_HOPS:
                parsed = urlparse(hop_url)
                if parsed.scheme not in ("http", "https") or not parsed.hostname:
                    return None, hop_url
                if SKIP_HOST_RE.search(parsed.hostname.lower()):
                    return None, hop_url
                ips = await resolve_public_ips(parsed.hostname, resolver)
                if not ips:
                    return None, hop_url

                async with client.stream(
                    "GET",
                    hop_url,
                    follow_redirects=False,
                    timeout=timeout,
                    headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5"},
                ) as resp:
                    if resp.status_code in (301, 302, 303, 307, 308):
                        loc = resp.headers.get("location")
                        if not loc:
                            return None, hop_url
                        hop_url = urljoin(hop_url, loc)
                        hops += 1
                        continue
                    if resp.status_code != 200:
                        return None, hop_url
                    ctype = (resp.headers.get("content-type") or "").lower()
                    if ctype and "html" not in ctype and "xhtml" not in ctype and "text/plain" not in ctype:
                        return None, hop_url
                    chunks: list[bytes] = []
                    total = 0
                    async for chunk in resp.aiter_bytes():
                        chunks.append(chunk)
                        total += len(chunk)
                        if total >= MAX_HTML_BYTES:
                            break
                    raw = b"".join(chunks)[:MAX_HTML_BYTES]
                    return raw.decode("utf-8", errors="ignore"), hop_url
            return None, hop_url
        except SsrfBlockedError:
            raise
        except Exception:
            if attempt + 1 >= max_attempts:
                return None, current_url
            await asyncio.sleep(0.3 * (attempt + 1))
    return None, current_url


async def inspect_company(
    company: CompanyRecord,
    *,
    client: Any,
    resolver: DnsResolverFn,
    timeout: float = DEFAULT_TIMEOUT_S,
    max_attempts: int = DEFAULT_MAX_ATTEMPTS,
    max_candidates: int = 6,
    detect_tech: bool = True,
) -> InspectionOutcome:
    """Tests ranked candidate domains for one company, stopping at the first strongly validated hit."""
    candidates = generate_domain_candidates(company, max_candidates=max_candidates)
    outcome = InspectionOutcome(status="no_domain_found", candidates_tested=len(candidates))
    if not candidates:
        return outcome

    latencies: list[float] = []
    saw_live_http = False

    for domain in candidates:
        try:
            ips = await resolve_public_ips(domain, resolver)
        except SsrfBlockedError:
            outcome.ssrf_blocked += 1
            continue
        if not ips:
            continue
        outcome.dns_valid += 1

        t0 = time.monotonic()
        html: str | None = None
        final_url = f"https://{domain}"
        for scheme in ("https", "http"):
            try:
                html, final_url = await safe_fetch_html(
                    f"{scheme}://{domain}",
                    client=client,
                    resolver=resolver,
                    timeout=timeout,
                    max_attempts=max_attempts,
                )
            except SsrfBlockedError:
                outcome.ssrf_blocked += 1
                html = None
                break
            if html:
                break
        latencies.append(time.monotonic() - t0)

        if not html:
            outcome.http_errors += 1
            continue

        outcome.http_ok += 1
        saw_live_http = True
        combined_html = html
        validation = validate_domain_match(company, combined_html)
        socials = extract_socials_from_html(combined_html)
        extra = extract_extra_socials(combined_html)
        tech = detect_tech_stack(combined_html) if detect_tech else []

        # Single-visit subpage pass (/contato, /sobre) ONLY if validation or socials are still missing
        if validation is None or len(socials) < 2:
            for sub_url in pick_contact_subpages(final_url, html, limit=MAX_SUBPAGES):
                try:
                    sub_html, _ = await safe_fetch_html(
                        sub_url,
                        client=client,
                        resolver=resolver,
                        timeout=timeout,
                        max_attempts=1,
                    )
                except SsrfBlockedError:
                    outcome.ssrf_blocked += 1
                    continue
                if not sub_html:
                    continue
                combined_html = f"{combined_html}\n{sub_html}"
                if validation is None:
                    validation = validate_domain_match(company, sub_html)
                for k, v in extract_socials_from_html(sub_html).items():
                    socials.setdefault(k, v)
                for k, v in extract_extra_socials(sub_html).items():
                    extra.setdefault(k, v)
                if detect_tech:
                    for t in detect_tech_stack(sub_html):
                        if t not in tech:
                            tech.append(t)
                if validation is not None and len(socials) >= 2:
                    break

        if validation is not None:
            canon_site = canonicalize_url(final_url, "website") or f"https://{domain}"
            outcome.status = "accepted"
            outcome.domain = domain
            outcome.website = canon_site
            outcome.validation = validation
            outcome.socials = socials
            outcome.extra_socials = extra
            outcome.tech_stack = tech
            outcome.avg_latency_s = sum(latencies) / len(latencies)
            return outcome

    outcome.status = "low_confidence" if saw_live_http else "no_domain_found"
    if latencies:
        outcome.avg_latency_s = sum(latencies) / len(latencies)
    return outcome


def build_keyset_query(
    *,
    after_cnpj: str,
    limit: int,
    sizes: list[str] | None = None,
    skip_corporate_email: bool = True,
) -> str:
    """Builds a pure keyset-paginated Postgres query (zero OFFSET) over active non-MEI head offices."""
    safe_after = re.sub(r"[^0-9]", "", after_cnpj)
    clauses = [
        'e."headOffice" = true',
        f"e.\"cnpj\" > '{safe_after}'",
        'COALESCE(c."mei", false) = false',
        'NOT EXISTS (SELECT 1 FROM "company_enrichments" ce WHERE ce."cnpj" = e."cnpj" AND ce."website" IS NOT NULL)',
    ]
    if sizes:
        clean_sizes = [re.sub(r"[^0-9A-Za-z]", "", s) for s in sizes if s.strip()]
        if clean_sizes:
            quoted = ", ".join(f"'{s}'" for s in clean_sizes)
            clauses.append(f'c."size" IN ({quoted})')
    if skip_corporate_email:
        clauses.append('e."emailDomain" IS NULL')
    where_sql = "\n      AND ".join(clauses)
    return f"""
    SELECT
      e."cnpj",
      e."root",
      COALESCE(e."tradeName", ''),
      COALESCE(c."legalName", ''),
      COALESCE(e."mainCnae", ''),
      COALESCE(e."phone", ''),
      COALESCE(e."postalCode", ''),
      COALESCE(ci."name", ''),
      COALESCE(e."state", ''),
      COALESCE(c."size", '')
    FROM "cnpj_establishments" e
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    WHERE {where_sql}
    ORDER BY e."cnpj" ASC
    LIMIT {int(limit)};
    """


def build_queue_claim_query(limit: int) -> str:
    """Claims a batch from `company_enrichments` using partial indexes + FOR UPDATE SKIP LOCKED."""
    return f"""
    WITH stale AS (
      SELECT q."cnpj", q."priority"
      FROM "company_enrichments" q
      WHERE q."status" = 'running'
        AND q."website" IS NULL
        AND q."updatedAt" < now() - interval '15 minutes'
        AND (q."nextCheckAt" IS NULL OR q."nextCheckAt" <= now())
      ORDER BY q."updatedAt" ASC, q."cnpj" ASC
      LIMIT {int(limit)}
      FOR UPDATE SKIP LOCKED
    ),
    pending AS (
      SELECT q."cnpj", q."priority"
      FROM "company_enrichments" q
      WHERE q."status" = 'pending'
        AND q."website" IS NULL
        AND (q."nextCheckAt" IS NULL OR q."nextCheckAt" <= now())
      ORDER BY q."priority" ASC, q."cnpj" ASC
      LIMIT {int(limit)}
      FOR UPDATE SKIP LOCKED
    ),
    next AS (
      SELECT c."cnpj"
      FROM (
        SELECT "cnpj", "priority" FROM stale
        UNION ALL
        SELECT "cnpj", "priority" FROM pending
      ) c
      ORDER BY c."priority" ASC, c."cnpj" ASC
      LIMIT {int(limit)}
    ),
    upd AS (
      UPDATE "company_enrichments" q
      SET "status" = 'running', "updatedAt" = now()
      FROM next
      WHERE q."cnpj" = next."cnpj"
      RETURNING q."cnpj"
    )
    SELECT
      e."cnpj",
      e."root",
      COALESCE(e."tradeName", ''),
      COALESCE(c."legalName", ''),
      COALESCE(e."mainCnae", ''),
      COALESCE(e."phone", ''),
      COALESCE(e."postalCode", ''),
      COALESCE(ci."name", ''),
      COALESCE(e."state", ''),
      COALESCE(c."size", '')
    FROM upd
    JOIN "cnpj_establishments" e ON e."cnpj" = upd."cnpj"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode";
    """


def _run_psql(pg_container: str, sql: str) -> str:
    res = subprocess.run(
        ["docker", "exec", "-i", pg_container, "sh", "-c", 'psql -v ON_ERROR_STOP=1 -F "\t" -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
        input=sql,
        text=True,
        capture_output=True,
        check=True,
    )
    return res.stdout


def fetch_companies_from_postgres(
    pg_container: str,
    *,
    from_queue: bool,
    after_cnpj: str,
    limit: int,
    sizes: list[str] | None,
    skip_corporate_email: bool,
) -> list[CompanyRecord]:
    sql = (
        build_queue_claim_query(limit)
        if from_queue
        else build_keyset_query(
            after_cnpj=after_cnpj,
            limit=limit,
            sizes=sizes,
            skip_corporate_email=skip_corporate_email,
        )
    )
    out = _run_psql(pg_container, sql)
    records: list[CompanyRecord] = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 10 or not parts[0].isdigit():
            continue
        records.append(CompanyRecord(*parts[:10]))
    return records


def release_unresolved_queue_rows(pg_container: str, items: list[tuple[str, str]]) -> None:
    """Marks unaccepted claimed queue rows back to `pending` with a 30-day retry and reason in lastError."""
    if not items:
        return
    values = ", ".join(
        f"('{re.sub(r'[^0-9]', '', cnpj)}', '{re.sub(r'[^a-z_]', '', reason)}')"
        for cnpj, reason in items
        if cnpj
    )
    if not values:
        return
    sql = f"""
    UPDATE "company_enrichments" q
    SET "status" = 'pending',
        "lastError" = v.reason,
        "nextCheckAt" = now() + interval '30 days',
        "updatedAt" = now()
    FROM (VALUES {values}) AS v(cnpj, reason)
    WHERE q."cnpj" = v.cnpj AND q."website" IS NULL;
    """
    _run_psql(pg_container, sql)


async def run_pipeline(args: argparse.Namespace) -> None:
    import httpx  # lazy import

    state: dict[str, Any] = {}
    if args.state_file and os.path.exists(args.state_file):
        with open(args.state_file, "r", encoding="utf-8") as fh:
            state = json.load(fh)

    after_cnpj = str(state.get("after_cnpj") or "")
    sizes = [s.strip() for s in args.sizes.split(",") if s.strip()] if args.sizes else None
    nameservers = [s.strip() for s in args.nameservers.split(",") if s.strip()] if args.nameservers else None
    dns_limiter = AsyncRateLimiter(args.dns_rps)
    resolver = await make_dnspython_resolver(nameservers=nameservers, timeout=3.0, rate_limiter=dns_limiter)
    controller = AdaptiveConcurrency(
        initial=args.concurrency,
        minimum=args.min_concurrency,
        maximum=args.max_concurrency,
    )

    stats: dict[str, Any] = {
        "companies_scanned": 0,
        "candidates_tested": 0,
        "dns_valid": 0,
        "http_ok": 0,
        "ssrf_blocked": 0,
        "accepted": 0,
        "accepted_cnpj": 0,
        "accepted_phone": 0,
        "accepted_cep_city": 0,
        "low_confidence": 0,
        "no_domain_found": 0,
        "http_errors": 0,
        "upserted": 0,
        "ig": 0,
        "fb": 0,
        "li": 0,
        "tech_detected": 0,
        "effective_concurrency": controller.current,
    }
    if isinstance(state.get("stats"), dict):
        for k in stats:
            if k in state["stats"] and isinstance(state["stats"][k], int):
                stats[k] = state["stats"][k]

    def save_checkpoint(cursor_cnpj: str) -> None:
        if not args.state_file:
            return
        os.makedirs(os.path.dirname(os.path.abspath(args.state_file)), exist_ok=True)
        with open(args.state_file, "w", encoding="utf-8") as fh:
            json.dump({"after_cnpj": cursor_cnpj, "stats": stats}, fh, indent=2)

    limits = httpx.Limits(
        max_connections=max(20, args.max_concurrency * 2),
        max_keepalive_connections=max(10, args.max_concurrency),
    )
    async with httpx.AsyncClient(limits=limits, verify=True, http2=False) as client:
        while True:
            if free_disk_pct("/") < args.min_disk_pct:
                print(f"[layer3] disk free below {args.min_disk_pct}%, stopping safely", flush=True)
                save_checkpoint(after_cnpj)
                break

            batch_limit = args.batch_size
            if args.limit > 0:
                rem = args.limit - stats["companies_scanned"]
                if rem <= 0:
                    break
                batch_limit = min(batch_limit, rem)

            companies = fetch_companies_from_postgres(
                args.pg_container,
                from_queue=args.from_queue,
                after_cnpj=after_cnpj,
                limit=batch_limit,
                sizes=sizes,
                skip_corporate_email=not args.include_corporate_email,
            )
            if not companies:
                break

            sem = asyncio.Semaphore(controller.current)

            async def worker(comp: CompanyRecord) -> tuple[CompanyRecord, InspectionOutcome]:
                async with sem:
                    res = await inspect_company(
                        comp,
                        client=client,
                        resolver=resolver,
                        timeout=args.timeout,
                        max_attempts=args.max_attempts,
                        max_candidates=args.max_candidates,
                        detect_tech=not args.no_tech,
                    )
                    return comp, res

            results = await asyncio.gather(*(worker(c) for c in companies))

            rows_to_upsert: list[dict[str, str | float | None]] = []
            unresolved_queue: list[tuple[str, str]] = []
            signals_lines: list[str] = []

            for comp, outcome in results:
                stats["companies_scanned"] += 1
                stats["candidates_tested"] += outcome.candidates_tested
                stats["dns_valid"] += outcome.dns_valid
                stats["http_ok"] += outcome.http_ok
                stats["ssrf_blocked"] += outcome.ssrf_blocked
                stats["http_errors"] += outcome.http_errors
                if outcome.dns_valid > 0:
                    controller.record(
                        errored=outcome.http_errors > 0 and outcome.http_ok == 0,
                        latency_s=outcome.avg_latency_s,
                    )

                if outcome.status == "accepted" and outcome.website and outcome.validation:
                    stats["accepted"] += 1
                    rule = outcome.validation.rule
                    if rule == "cnpj":
                        stats["accepted_cnpj"] += 1
                    elif rule == "phone":
                        stats["accepted_phone"] += 1
                    else:
                        stats["accepted_cep_city"] += 1
                    conf = outcome.validation.confidence
                    row: dict[str, str | float | None] = {
                        "cnpj": comp.cnpj,
                        "website": outcome.website,
                        "website_src": "domain_heuristic",
                        "website_conf": conf,
                    }
                    if outcome.socials.get("instagram"):
                        stats["ig"] += 1
                        row.update({"instagram": outcome.socials["instagram"], "instagram_src": "domain_heuristic", "instagram_conf": conf})
                    if outcome.socials.get("facebook"):
                        stats["fb"] += 1
                        row.update({"facebook": outcome.socials["facebook"], "facebook_src": "domain_heuristic", "facebook_conf": conf})
                    if outcome.socials.get("linkedin"):
                        stats["li"] += 1
                        row.update({"linkedin": outcome.socials["linkedin"], "linkedin_src": "domain_heuristic", "linkedin_conf": conf})
                    if outcome.tech_stack:
                        stats["tech_detected"] += 1
                    rows_to_upsert.append(row)
                    if args.signals_jsonl:
                        signals_lines.append(
                            json.dumps(
                                {
                                    "cnpj": comp.cnpj,
                                    "website": outcome.website,
                                    "rule": rule,
                                    "confidence": conf,
                                    "tech_stack": outcome.tech_stack,
                                    "extra_socials": outcome.extra_socials,
                                },
                                ensure_ascii=False,
                            )
                        )
                elif outcome.status == "low_confidence":
                    stats["low_confidence"] += 1
                    unresolved_queue.append((comp.cnpj, "low_confidence"))
                else:
                    stats["no_domain_found"] += 1
                    unresolved_queue.append((comp.cnpj, "no_domain_found"))

            if not args.dry_run:
                if rows_to_upsert:
                    stats["upserted"] += apply_enrichment_rows_to_postgres(
                        rows_to_upsert,
                        pg_container=args.pg_container,
                        segment="domain_heuristic",
                    )
                if args.from_queue and unresolved_queue:
                    release_unresolved_queue_rows(args.pg_container, unresolved_queue)

            if args.signals_jsonl and signals_lines:
                os.makedirs(os.path.dirname(os.path.abspath(args.signals_jsonl)), exist_ok=True)
                with open(args.signals_jsonl, "a", encoding="utf-8") as fh:
                    fh.write("\n".join(signals_lines) + "\n")

            after_cnpj = companies[-1].cnpj
            stats["effective_concurrency"] = controller.current
            save_checkpoint(after_cnpj)

            err_denom = max(1, stats["http_ok"] + stats["http_errors"])
            err_pct = (stats["http_errors"] * 100.0) / err_denom
            cov_pct = (stats["accepted"] * 100.0) / max(1, stats["companies_scanned"])
            print(
                f"[layer3] scanned={stats['companies_scanned']} dns={stats['dns_valid']} httpOk={stats['http_ok']} "
                f"accepted={stats['accepted']} ({cov_pct:.2f}% | cnpj={stats['accepted_cnpj']} phone={stats['accepted_phone']} "
                f"cep={stats['accepted_cep_city']}) lowConf={stats['low_confidence']} ssrf={stats['ssrf_blocked']} "
                f"upserted={stats['upserted']} ig={stats['ig']} fb={stats['fb']} li={stats['li']} tech={stats['tech_detected']} "
                f"errRate={err_pct:.1f}% conc={controller.current} cursor={after_cnpj}",
                flush=True,
            )

    print(f"DONE layer3: {json.dumps(stats)}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Layer 3 zero-cost heuristic domain discovery + DNS/HTTP validator")
    parser.add_argument("--pg-container", default=os.environ.get("POSTGRES_CONTAINER", "althius-prod-postgres-1"))
    parser.add_argument("--from-queue", action="store_true", help="Claim pending rows from company_enrichments via SKIP LOCKED")
    parser.add_argument("--sizes", help="Optional comma-separated Receita sizes to prioritize (e.g. 03,05)")
    parser.add_argument("--include-corporate-email", action="store_true", help="Also scan rows that already have emailDomain")
    parser.add_argument("--concurrency", type=int, default=50, help="Initial async concurrency (default: 50)")
    parser.add_argument("--min-concurrency", type=int, default=10)
    parser.add_argument("--max-concurrency", type=int, default=80)
    parser.add_argument("--dns-rps", type=float, default=250.0, help="Max DNS lookups per second (default: 250)")
    parser.add_argument("--nameservers", help="Optional comma-separated DNS resolver IPs (e.g. 1.1.1.1,8.8.8.8)")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_S, help="HTTP timeout per request in seconds (default: 6)")
    parser.add_argument("--max-attempts", type=int, default=DEFAULT_MAX_ATTEMPTS, help="Max HTTP attempts per URL (default: 2)")
    parser.add_argument("--max-candidates", type=int, default=6, help="Max domain candidates per company (default: 6)")
    parser.add_argument("--batch-size", type=int, default=200, help="Postgres keyset batch size (default: 200)")
    parser.add_argument("--limit", type=int, default=0, help="Stop after N companies (0 = unlimited)")
    parser.add_argument("--state-file", help="Resumable checkpoint JSON file path")
    parser.add_argument("--signals-jsonl", help="Optional JSONL output for tech_stack and extra socials")
    parser.add_argument("--no-tech", action="store_true", help="Disable regex tech stack detection")
    parser.add_argument("--min-disk-pct", type=float, default=15.0)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    asyncio.run(run_pipeline(args))


if __name__ == "__main__":
    main()
