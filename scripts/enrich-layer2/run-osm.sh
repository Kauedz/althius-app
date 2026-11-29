#!/usr/bin/env bash
# Downloads one Geofabrik regional Brazil PBF, runs osm_enrich.py in a throwaway venv under
# nice/ionice, upserts verified website/social hits via COALESCE (never truncates), and deletes
# the PBF immediately on exit.
#
# Usage:
#   run-osm.sh https://download.geofabrik.de/south-america/brazil/sudeste-latest.osm.pbf [--dry-run]
set -euo pipefail
URL="${1:?pbf url}"
shift || true
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d /tmp/enrich-osm.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

free_pct() { df -P / | awk 'NR==2 {printf "%d", ($4*100)/$2}'; }
[ "$(free_pct)" -ge 20 ] || { echo "disk free below 20%, aborting"; exit 1; }

python3 -m venv "$WORK/venv"
"$WORK/venv/bin/pip" install -q osmium
curl -fsSL -o "$WORK/region.pbf" "$URL"
nice -n 10 ionice -c3 "$WORK/venv/bin/python" "$HERE/osm_enrich.py" "$WORK/region.pbf" "$@"
rm -f "$WORK/region.pbf"
