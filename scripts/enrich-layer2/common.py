#!/usr/bin/env python3
"""Shared pure-Python helpers for Layer 2 zero-cost enrichment (Common Crawl .br & OSM Brazil)."""
import csv
import os
import re
import shutil
import subprocess
import tempfile
import unicodedata
from urllib.parse import urlparse

SKIP_HOST_RE = re.compile(
    r"(econodata|casadosdados|cnpj\.biz|cnpj\.info|cnpj\.services|cnpja\.com|consultacnpj|"
    r"consultasocio|receitaws|empresite|informecadastral|solutudo|guiamais|telelistas|"
    r"apontador|escavador|serasa|infoplex|transparencia\.cc|cadastroempresa|empresasdobrasil|"
    r"listamais|b2bleads|gupy\.io|glassdoor|reclameaqui|jusbrasil|jus\.com\.br|migalhas\.com\.br|"
    r"conjur\.com\.br|oab\.org\.br|crcsp\.org\.br|(\.|^)gov\.br$|(\.|^)jus\.br$|google\.|bing\.|"
    r"wikipedia\.|youtube\.|apple\.com|play\.google|yelp\.|tripadvisor\.|ifood\.com\.br|"
    r"mercadolivre\.com\.br|olx\.com\.br|amazon\.com|magazineluiza\.com\.br|americanas\.com\.br|"
    r"sedo\.com|hugedomains\.com|godaddy\.com|registro\.br|blogspot\.com|wordpress\.com|"
    r"wixsite\.com|linktr\.ee|bio\.link|beacons\.ai|wa\.me|whatsapp\.com)",
    re.IGNORECASE,
)

GENERIC_SOCIAL_HANDLES = {
    "wix", "wordpress", "wordpressdotcom", "elementor", "shopify", "rdstation", "webflow",
    "squarespace", "godaddy", "locaweb", "hostgator", "traytecnologia", "nuvemshop", "vtex",
    "meta", "facebook", "instagram", "linkedin", "google", "whatsapp", "sharer", "sharer.php",
    "share", "share.php", "intent", "home", "pages", "profile.php", "dialog", "plugins",
    "policies", "privacy", "terms", "help", "about", "company", "in", "tr", "p", "reel",
    "stories", "explore", "accounts", "legal", "directory", "watch", "events", "groups",
    "permalink.php", "photo", "login",
}

GENERIC_BRAND_TOKENS = {
    "ltda", "eireli", "limitada", "sociedade", "simples", "unipessoal", "empresarial",
    "empresa", "empresas", "servicos", "servico", "contabilidade", "contabil", "contabeis",
    "contador", "contadores", "assessoria", "consultoria", "escritorio", "advocacia",
    "advogado", "advogados", "associados", "associadas", "juridico", "juridica", "comercio",
    "comercial", "industria", "industrial", "solucoes", "tecnologia", "sistemas", "informatica",
    "engenharia", "arquitetura", "construcao", "construcoes", "construtora", "imobiliaria",
    "imoveis", "logistica", "transporte", "transportes", "clinica", "medica", "odontologica",
    "saude", "centro", "instituto", "escola", "educacao", "restaurante", "lanchonete",
    "alimentos", "bebidas", "brasil", "brasileira", "brasileiro", "nacional", "grupo",
    "gestao", "administracao", "participacoes", "holding", "empreendimentos", "projetos",
    "digital", "online", "studio", "agencia", "marketing", "publicidade", "loja", "casa",
    "auto", "posto", "supermercado", "mercado", "padaria", "farmacia", "drogaria", "hotel",
}

SOCIAL_URL_RE = re.compile(
    r"https?://(?:www\.|m\.|br\.)?(?:instagram\.com|facebook\.com|fb\.com|linkedin\.com)/[^\s\"'<>\\)]+",
    re.IGNORECASE,
)
FORMATTED_CNPJ_RE = re.compile(r"(?<!\d)(\d{2})\.(\d{3})\.(\d{3})/(\d{4})-(\d{2})(?!\d)")
LABELED_CNPJ_RE = re.compile(r"cnpj\s*[:nº°.\-]*\s*(\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2})", re.IGNORECASE)


def is_valid_cnpj(raw: str) -> bool:
    """Validates a 14-digit Brazilian CNPJ using Receita mod-11 check digits."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) != 14 or len(set(digits)) == 1:
        return False
    nums = [int(ch) for ch in digits]
    w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    r1 = sum(a * b for a, b in zip(nums[:12], w1)) % 11
    d1 = 0 if r1 < 2 else 11 - r1
    if nums[12] != d1:
        return False
    w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    r2 = sum(a * b for a, b in zip(nums[:13], w2)) % 11
    d2 = 0 if r2 < 2 else 11 - r2
    return nums[13] == d2


def extract_cnpjs_from_html(html: str) -> list[str]:
    """Returns deduplicated valid 14-digit CNPJs found in HTML (formatted or CNPJ-labeled)."""
    found: list[str] = []
    seen: set[str] = set()
    for m in FORMATTED_CNPJ_RE.finditer(html):
        digits = "".join(m.groups())
        if digits not in seen and is_valid_cnpj(digits):
            seen.add(digits)
            found.append(digits)
    for m in LABELED_CNPJ_RE.finditer(html):
        digits = re.sub(r"\D", "", m.group(1))
        if digits not in seen and is_valid_cnpj(digits):
            seen.add(digits)
            found.append(digits)
    return found


def canonicalize_url(raw: str, kind: str) -> str | None:
    """Normalizes a website or social URL to a clean company page, rejecting noise/directories."""
    if not raw:
        return None
    cleaned = raw.strip()
    if kind == "instagram" and cleaned.startswith("@"):
        cleaned = f"https://www.instagram.com/{cleaned[1:]}"
    elif not re.match(r"^https?://", cleaned, re.IGNORECASE):
        if "." not in cleaned or " " in cleaned:
            return None
        cleaned = f"https://{cleaned}"
    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return None
    host = parsed.hostname.lower().removeprefix("www.")
    path = parsed.path.rstrip("/")

    if kind == "instagram":
        if not (host == "instagram.com" or host.endswith(".instagram.com")):
            return None
        m = re.match(r"^/([A-Za-z0-9._]+)$", path)
        if not m:
            return None
        handle = m.group(1)
        if len(handle) < 2 or handle.lower() in GENERIC_SOCIAL_HANDLES:
            return None
        return f"https://www.instagram.com/{handle}"

    if kind == "facebook":
        if not (host in ("facebook.com", "fb.com") or host.endswith(".facebook.com")):
            return None
        m = re.match(r"^/([^/]+)", path)
        if not m:
            return None
        handle = m.group(1)
        if len(handle) < 2 or handle.lower() in GENERIC_SOCIAL_HANDLES:
            return None
        return f"https://www.facebook.com/{handle}"

    if kind == "linkedin":
        if not (host == "linkedin.com" or host.endswith(".linkedin.com")):
            return None
        m = re.match(r"^/(company|school)/([^/]+)", path, re.IGNORECASE)
        if not m:
            return None
        seg, slug = m.group(1).lower(), m.group(2)
        if len(slug) < 2 or slug.lower() in GENERIC_SOCIAL_HANDLES:
            return None
        return f"https://www.linkedin.com/{seg}/{slug}"

    if (
        SKIP_HOST_RE.search(host)
        or host.endswith("instagram.com")
        or host.endswith("facebook.com")
        or host == "fb.com"
        or host.endswith("linkedin.com")
    ):
        return None
    base = f"{parsed.scheme}://{parsed.hostname.lower()}"
    return base if path in ("", "/") else f"{base}{path}"


def extract_socials_from_html(html: str) -> dict[str, str]:
    """Extracts canonical instagram, facebook, and linkedin URLs from HTML / JSON-LD."""
    normalized = html.replace("\\/", "/")
    out: dict[str, str] = {}
    for m in SOCIAL_URL_RE.finditer(normalized):
        raw = re.sub(r"(?:&quot;|&amp;|[,.;)\\])+$", "", m.group(0), flags=re.IGNORECASE)
        for kind in ("instagram", "facebook", "linkedin"):
            if kind not in out:
                hit = canonicalize_url(raw, kind)
                if hit:
                    out[kind] = hit
        if len(out) == 3:
            break
    return out


def fold_text(value: str | None) -> str:
    text = unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def distinctive_tokens(value: str | None) -> set[str]:
    return {
        w for w in fold_text(value).split()
        if len(w) >= 4 and w not in GENERIC_BRAND_TOKENS and not w.isdigit()
    }


def normalize_br_phone(raw: str | None) -> str | None:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("55") and len(digits) in (12, 13):
        digits = digits[2:]
    if digits.startswith("0") and len(digits) in (11, 12):
        digits = digits[1:]
    return digits if len(digits) in (10, 11) else None


def normalize_cep(raw: str | None) -> str | None:
    digits = re.sub(r"\D", "", raw or "")
    return digits if len(digits) == 8 else None


def free_disk_pct(path: str = "/") -> float:
    usage = shutil.disk_usage(path)
    return (usage.free * 100.0) / usage.total


def apply_enrichment_rows_to_postgres(
    rows: list[dict[str, str | float | None]],
    *,
    pg_container: str,
    segment: str,
) -> int:
    """
    Loads verified enrichment rows into Postgres via a staging temp table joined against
    cnpj_establishments (active CNPJs only) and upserts with COALESCE (never overwrites non-null
    fields, never writes empty rows, never TRUNCATEs).
    """
    if not rows:
        return 0
    if not re.fullmatch(r"[a-z0-9_]+", segment):
        raise ValueError(f"invalid segment: {segment}")
    with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="", encoding="utf-8") as tmp:
        writer = csv.writer(tmp)
        writer.writerow([
            "cnpj", "website", "website_src", "website_conf",
            "instagram", "instagram_src", "instagram_conf",
            "facebook", "facebook_src", "facebook_conf",
            "linkedin", "linkedin_src", "linkedin_conf",
        ])
        for r in rows:
            if not (r.get("website") or r.get("instagram") or r.get("facebook") or r.get("linkedin")):
                continue
            writer.writerow([
                r["cnpj"],
                r.get("website") or "", r.get("website_src") or "", r.get("website_conf") or "",
                r.get("instagram") or "", r.get("instagram_src") or "", r.get("instagram_conf") or "",
                r.get("facebook") or "", r.get("facebook_src") or "", r.get("facebook_conf") or "",
                r.get("linkedin") or "", r.get("linkedin_src") or "", r.get("linkedin_conf") or "",
            ])
        csv_path = tmp.name

    remote_csv = f"/tmp/layer2_stage_{os.getpid()}.csv"
    sql = f"""
    CREATE TEMP TABLE l2_stage (
      cnpj text,
      website text, website_src text, website_conf double precision,
      instagram text, instagram_src text, instagram_conf double precision,
      facebook text, facebook_src text, facebook_conf double precision,
      linkedin text, linkedin_src text, linkedin_conf double precision
    );
    \\copy l2_stage FROM '{remote_csv}' CSV HEADER NULL ''
    WITH dedup AS (
      SELECT DISTINCT ON (s.cnpj)
        est.cnpj, est.root,
        s.website, s.website_src, s.website_conf,
        s.instagram, s.instagram_src, s.instagram_conf,
        s.facebook, s.facebook_src, s.facebook_conf,
        s.linkedin, s.linkedin_src, s.linkedin_conf
      FROM l2_stage s
      JOIN cnpj_establishments est ON est.cnpj = s.cnpj
      WHERE s.website IS NOT NULL OR s.instagram IS NOT NULL OR s.facebook IS NOT NULL OR s.linkedin IS NOT NULL
      ORDER BY s.cnpj, COALESCE(s.website_conf, 0) DESC
    ),
    upserted AS (
      INSERT INTO company_enrichments (
        cnpj, root, segment, priority, status,
        website, "websiteSource", "websiteConfidence",
        instagram, "instagramSource", "instagramConfidence",
        facebook, "facebookSource", "facebookConfidence",
        linkedin, "linkedinSource", "linkedinConfidence",
        "checkedAt", "nextCheckAt", "updatedAt"
      )
      SELECT
        cnpj, root, '{segment}', 20, 'done',
        website, website_src, website_conf,
        instagram, instagram_src, instagram_conf,
        facebook, facebook_src, facebook_conf,
        linkedin, linkedin_src, linkedin_conf,
        now(), now() + interval '30 days', now()
      FROM dedup
      ON CONFLICT (cnpj) DO UPDATE SET
        status = CASE WHEN company_enrichments.status IN ('pending', 'running') THEN 'done' ELSE company_enrichments.status END,
        website = COALESCE(company_enrichments.website, EXCLUDED.website),
        "websiteSource" = CASE WHEN company_enrichments.website IS NULL THEN EXCLUDED."websiteSource" ELSE company_enrichments."websiteSource" END,
        "websiteConfidence" = CASE WHEN company_enrichments.website IS NULL THEN EXCLUDED."websiteConfidence" ELSE company_enrichments."websiteConfidence" END,
        instagram = COALESCE(company_enrichments.instagram, EXCLUDED.instagram),
        "instagramSource" = CASE WHEN company_enrichments.instagram IS NULL THEN EXCLUDED."instagramSource" ELSE company_enrichments."instagramSource" END,
        "instagramConfidence" = CASE WHEN company_enrichments.instagram IS NULL THEN EXCLUDED."instagramConfidence" ELSE company_enrichments."instagramConfidence" END,
        facebook = COALESCE(company_enrichments.facebook, EXCLUDED.facebook),
        "facebookSource" = CASE WHEN company_enrichments.facebook IS NULL THEN EXCLUDED."facebookSource" ELSE company_enrichments."facebookSource" END,
        "facebookConfidence" = CASE WHEN company_enrichments.facebook IS NULL THEN EXCLUDED."facebookConfidence" ELSE company_enrichments."facebookConfidence" END,
        linkedin = COALESCE(company_enrichments.linkedin, EXCLUDED.linkedin),
        "linkedinSource" = CASE WHEN company_enrichments.linkedin IS NULL THEN EXCLUDED."linkedinSource" ELSE company_enrichments."linkedinSource" END,
        "linkedinConfidence" = CASE WHEN company_enrichments.linkedin IS NULL THEN EXCLUDED."linkedinConfidence" ELSE company_enrichments."linkedinConfidence" END,
        "checkedAt" = COALESCE(company_enrichments."checkedAt", now()),
        "updatedAt" = now()
      RETURNING 1
    )
    SELECT count(*) FROM upserted;
    """
    try:
        subprocess.run(["docker", "cp", csv_path, f"{pg_container}:{remote_csv}"], check=True)
        res = subprocess.run(
            ["docker", "exec", "-i", pg_container, "sh", "-c", 'psql -v ON_ERROR_STOP=1 -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input=sql,
            text=True,
            capture_output=True,
            check=True,
        )
        lines = [line.strip() for line in res.stdout.splitlines() if line.strip().isdigit()]
        return int(lines[-1]) if lines else 0
    finally:
        subprocess.run(["docker", "exec", pg_container, "rm", "-f", remote_csv], check=False)
        if os.path.exists(csv_path):
            os.remove(csv_path)
