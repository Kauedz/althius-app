#!/usr/bin/env python3
"""Offline OpenStreetMap Brazil digital-presence enricher (US$ 0).

Reads one Geofabrik regional PBF, extracts businesses that carry website or social links, matches
them against active Receita establishments using Postgres phone / postalCode indexes plus strict
brand-token confirmation, and upserts verified hits via COALESCE (never overwrites existing data).
"""
import argparse
import csv
import json
import os
import subprocess
import tempfile

from common import (
    apply_enrichment_rows_to_postgres,
    canonicalize_url,
    distinctive_tokens,
    fold_text,
    normalize_br_phone,
    normalize_cep,
)


MAX_CEP_ROOTS_PER_OSM_ITEM = 3

CEP_STOP_TOKENS = {
    "academia", "agencia", "arena", "associacao", "avenida", "banco", "brasil", "brasileira",
    "caixa", "camara", "campus", "cartorio", "casa", "center", "central", "centro", "clinica",
    "clube", "colegio", "condominio", "correios", "edificio", "escola", "estadual", "estrada",
    "faculdade", "farmacia", "federal", "filial", "fundacao", "galeria", "galerias", "hospital",
    "hotel", "igreja", "instituto", "jardim", "leste", "loja", "lojas", "matriz", "mercado",
    "municipal", "municipio", "museu", "nacional", "norte", "nossa", "oeste", "oficina",
    "padaria", "paroquia", "parque", "ponto", "posto", "pousada", "praca", "prefeitura",
    "regional", "restaurante", "rodovia", "santa", "santo", "sede", "senhora", "shopping",
    "sindicato", "supermercado", "teatro", "torre", "unidade", "universidade", "vila",
}


def is_street_cep(cep: str | None) -> bool:
    """Returns True only for 8-digit street-level CEPs (rejects generic municipal *000 CEPs)."""
    return bool(cep and len(cep) == 8 and cep.isdigit() and not cep.endswith("000"))


def extract_osm_businesses(pbf_path: str) -> list[dict[str, str]]:
    """Extracts OSM nodes and ways that have a business name and at least one website/social tag."""
    import osmium  # installed inside throwaway venv by run-osm.sh

    items: list[dict[str, str]] = []

    def inspect_tags(tags) -> None:
        name = (tags.get("name") or "").strip()
        if not name:
            return
        website = canonicalize_url(tags.get("website") or tags.get("contact:website") or tags.get("url") or "", "website")
        ig = canonicalize_url(tags.get("contact:instagram") or tags.get("instagram") or "", "instagram")
        fb = canonicalize_url(tags.get("contact:facebook") or tags.get("facebook") or "", "facebook")
        li = canonicalize_url(tags.get("contact:linkedin") or tags.get("linkedin") or "", "linkedin")
        if not (website or ig or fb or li):
            return
        phone = normalize_br_phone(tags.get("contact:phone") or tags.get("phone"))
        cep = normalize_cep(tags.get("addr:postcode"))
        if cep and not is_street_cep(cep):
            cep = None
        if not phone and not cep:
            return
        items.append({
            "name": name,
            "phone": phone or "",
            "cep": cep or "",
            "website": website or "",
            "instagram": ig or "",
            "facebook": fb or "",
            "linkedin": li or "",
        })

    class Handler(osmium.SimpleHandler):
        def node(self, n):
            if n.tags:
                inspect_tags(n.tags)

        def way(self, w):
            if w.tags:
                inspect_tags(w.tags)

    Handler().apply_file(pbf_path, locations=False)
    return items


def match_osm_to_receita(
    osm_name: str,
    matched_by: str,
    trade_name: str | None,
    legal_name: str | None,
    city_name: str | None = None,
) -> float | None:
    """
    Confirms brand overlap between an OSM business and a Receita establishment:
    - Phone match requires >= 1 overlapping distinctive token (or folded name containment) -> 0.95
    - CEP match strips city-name and venue stop-tokens and requires strong brand overlap
      (>= max(2, ceil(|osm_brand|/2)) or exact folded containment covering all brand tokens) -> 0.88
    """
    osm_tokens = distinctive_tokens(osm_name)
    co_tokens = distinctive_tokens(trade_name) | distinctive_tokens(legal_name)
    overlap = osm_tokens & co_tokens

    osm_fold = fold_text(osm_name)
    trade_fold = fold_text(trade_name)
    legal_fold = fold_text(legal_name)
    exact_fold = len(osm_fold) >= 5 and (
        (trade_fold and (osm_fold in trade_fold or trade_fold in osm_fold))
        or (legal_fold and osm_fold in legal_fold)
    )

    if matched_by == "phone":
        if overlap or exact_fold:
            return 0.95
        return None
    if matched_by == "cep":
        city_tokens = distinctive_tokens(city_name)
        osm_brand = osm_tokens - city_tokens - CEP_STOP_TOKENS
        co_brand = co_tokens - city_tokens - CEP_STOP_TOKENS
        if not osm_brand:
            return None
        brand_overlap = osm_brand & co_brand
        needed = max(2, (len(osm_brand) + 1) // 2)
        if len(brand_overlap) >= needed:
            return 0.88
        if exact_fold and brand_overlap == osm_brand:
            return 0.88
        return None
    return None


def filter_cep_fanout(
    candidates: list[tuple[int, str, str, float]],
    max_cep_roots: int = MAX_CEP_ROOTS_PER_OSM_ITEM,
) -> list[tuple[int, str, str, float]]:
    """Drops CEP matches for any OSM item that fans out to more than `max_cep_roots` distinct CNPJ roots."""
    cep_roots_by_idx: dict[int, set[str]] = {}
    for idx, via, cnpj, _conf in candidates:
        if via == "cep":
            cep_roots_by_idx.setdefault(idx, set()).add(cnpj[:8])
    blocked_cep_idx = {idx for idx, roots in cep_roots_by_idx.items() if len(roots) > max_cep_roots}
    return [c for c in candidates if not (c[1] == "cep" and c[0] in blocked_cep_idx)]


def query_receita_candidates(items: list[dict[str, str]], pg_container: str) -> list[dict[str, str | float | None]]:
    """Joins extracted OSM items against Postgres by indexed phone or street CEP and filters by brand."""
    if not items:
        return []
    with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="", encoding="utf-8") as tmp:
        writer = csv.writer(tmp)
        writer.writerow(["idx", "phone", "cep"])
        for i, item in enumerate(items):
            writer.writerow([i, item["phone"], item["cep"] if is_street_cep(item["cep"]) else ""])
        csv_path = tmp.name

    remote_csv = f"/tmp/osm_lookup_{os.getpid()}.csv"
    sql = f"""
    CREATE TEMP TABLE osm_in (idx integer, phone text, cep text);
    \\copy osm_in FROM '{remote_csv}' CSV HEADER NULL ''
    WITH phone_hits AS (
      SELECT o.idx, 'phone' AS via, e.cnpj, e."tradeName", c."legalName", city.name AS "cityName"
      FROM osm_in o
      JOIN cnpj_establishments e ON e.phone = o.phone
      LEFT JOIN cnpj_companies c ON c.root = e.root
      LEFT JOIN cnpj_cities city ON city.code = e."cityCode"
      WHERE o.phone IS NOT NULL
    ),
    cep_hits AS (
      SELECT o.idx, 'cep' AS via, e.cnpj, e."tradeName", c."legalName", city.name AS "cityName"
      FROM osm_in o
      JOIN cnpj_establishments e ON e."postalCode" = o.cep
      LEFT JOIN cnpj_companies c ON c.root = e.root
      LEFT JOIN cnpj_cities city ON city.code = e."cityCode"
      WHERE o.cep IS NOT NULL
        AND right(o.cep, 3) <> '000'
        AND NOT EXISTS (SELECT 1 FROM phone_hits p WHERE p.idx = o.idx)
    )
    SELECT idx, via, cnpj, COALESCE("tradeName", ''), COALESCE("legalName", ''), COALESCE("cityName", '')
    FROM (SELECT * FROM phone_hits UNION ALL SELECT * FROM cep_hits) u;
    """
    matched_rows: list[dict[str, str | float | None]] = []
    try:
        subprocess.run(["docker", "cp", csv_path, f"{pg_container}:{remote_csv}"], check=True)
        res = subprocess.run(
            ["docker", "exec", "-i", pg_container, "sh", "-c", 'psql -v ON_ERROR_STOP=1 -F "\t" -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input=sql,
            text=True,
            capture_output=True,
            check=True,
        )
        accepted: list[tuple[int, str, str, float]] = []
        for line in res.stdout.splitlines():
            parts = line.split("\t")
            if len(parts) < 6 or not parts[0].isdigit():
                continue
            idx, via, cnpj, trade, legal, city = (
                int(parts[0]), parts[1], parts[2], parts[3], parts[4], parts[5]
            )
            item = items[idx]
            conf = match_osm_to_receita(item["name"], via, trade, legal, city_name=city)
            if conf is None:
                continue
            accepted.append((idx, via, cnpj, conf))

        for idx, _via, cnpj, conf in filter_cep_fanout(accepted):
            item = items[idx]
            row: dict[str, str | float | None] = {"cnpj": cnpj}
            if item["website"]:
                row.update({"website": item["website"], "website_src": "osm", "website_conf": conf})
            if item["instagram"]:
                row.update({"instagram": item["instagram"], "instagram_src": "osm", "instagram_conf": conf})
            if item["facebook"]:
                row.update({"facebook": item["facebook"], "facebook_src": "osm", "facebook_conf": conf})
            if item["linkedin"]:
                row.update({"linkedin": item["linkedin"], "linkedin_src": "osm", "linkedin_conf": conf})
            matched_rows.append(row)
    finally:
        subprocess.run(["docker", "exec", pg_container, "rm", "-f", remote_csv], check=False)
        if os.path.exists(csv_path):
            os.remove(csv_path)
    return matched_rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Offline OSM Brazil digital-presence enricher")
    parser.add_argument("pbf", help="Path to regional Geofabrik .osm.pbf file")
    parser.add_argument("--pg-container", default=os.environ.get("POSTGRES_CONTAINER"), required="POSTGRES_CONTAINER" not in os.environ)
    parser.add_argument("--batch-size", type=int, default=2000)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    items = extract_osm_businesses(args.pbf)
    print(f"[osm-enrich] extracted {len(items)} OSM businesses with website/socials + phone/CEP", flush=True)
    total_matched = 0
    total_upserted = 0
    for start in range(0, len(items), args.batch_size):
        chunk = items[start:start + args.batch_size]
        matched = query_receita_candidates(chunk, args.pg_container)
        total_matched += len(matched)
        if matched and not args.dry_run:
            total_upserted += apply_enrichment_rows_to_postgres(
                matched, pg_container=args.pg_container, segment="osm"
            )
    print(f"DONE osm-enrich: {json.dumps({'extracted': len(items), 'matched': total_matched, 'upserted': total_upserted, 'dry_run': args.dry_run})}", flush=True)


if __name__ == "__main__":
    main()
