#!/bin/bash
# Geocodes the establishments of one UF from a Geofabrik regional PBF and upserts them into cnpj_geocodes.
# Usage: run.sh <UF> <pbf-url>      (run on the database host, ideally off-peak)
# Never truncates: only CNPJs missing from cnpj_geocodes are exported and inserted, so SP capital and any
# earlier state stay untouched.
set -euo pipefail
UF="${1:?UF}"; URL="${2:?pbf url}"
[[ "$UF" =~ ^[A-Z]{2}$ ]] || { echo "UF must be two capital letters"; exit 1; }
PG="${POSTGRES_CONTAINER:?POSTGRES_CONTAINER is the name of the Postgres container}"
WORK="$(mktemp -d /tmp/geocode-osm.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
HERE="$(cd "$(dirname "$0")" && pwd)"
psql_c() { docker exec -i "$PG" sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh "$@"; }

free_pct() { df -P / | awk 'NR==2 {printf "%d", ($4*100)/$2}'; }
[ "$(free_pct)" -ge 20 ] || { echo "disk free below 20%, aborting"; exit 1; }

python3 -m venv "$WORK/venv" && "$WORK/venv/bin/pip" install -q osmium
curl -fsSL -o "$WORK/region.pbf" "$URL"

psql_c -c "\copy (
  SELECT e.cnpj, e.street, e.number,
         COALESCE(c.lat, y.lat) AS ref_lat, COALESCE(c.lng, y.lng) AS ref_lng,
         CASE WHEN c.cep IS NOT NULL THEN 'cep' ELSE 'city' END AS ref_kind
  FROM cnpj_establishments e
  LEFT JOIN cep_geo c ON c.cep = e.\"postalCode\"
  JOIN cnpj_city_geo y ON y.code = e.\"cityCode\"
  WHERE e.state = '$UF' AND e.street IS NOT NULL AND e.street <> ''
    AND NOT EXISTS (SELECT 1 FROM cnpj_geocodes g WHERE g.cnpj = e.cnpj)
) TO STDOUT CSV HEADER" > "$WORK/addresses.csv"

nice -n 10 ionice -c3 "$WORK/venv/bin/python" "$HERE/geocode.py" "$WORK/addresses.csv" "$WORK/region.pbf" "$WORK/out.csv"
rm -f "$WORK/region.pbf"

docker cp "$WORK/out.csv" "$PG:/tmp/geocodes_stage.csv"
psql_c <<SQL
CREATE TEMP TABLE geocodes_stage (cnpj text, lat double precision, lng double precision, method text);
\\copy geocodes_stage FROM '/tmp/geocodes_stage.csv' CSV HEADER
INSERT INTO cnpj_geocodes (cnpj, lat, lng, method)
SELECT cnpj, lat, lng, method FROM geocodes_stage
ON CONFLICT (cnpj) DO NOTHING;
SELECT method, count(*) FROM cnpj_geocodes GROUP BY 1;
SQL
docker exec "$PG" rm -f /tmp/geocodes_stage.csv
psql_c -c 'ANALYZE cnpj_geocodes'
