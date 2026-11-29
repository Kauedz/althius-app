#!/usr/bin/env bash
# Runs Layer 3 heuristic domain discovery + DNS/HTTP validation in a lightweight venv
# (httpx + dnspython only, no browser/Playwright/SQLite/Redis) under nice/ionice.
#
# Usage:
#   run-heuristic.sh --dry-run --limit 100
#   run-heuristic.sh --sizes 03,05 --concurrency 50 --state-file /root/enrichment-state/l3-heuristic.json
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
VENV_DIR="${ALTHIUS_L3_VENV:-/tmp/althius-l3-venv}"

free_pct() { df -P / | awk 'NR==2 {printf "%d", ($4*100)/$2}'; }
[ "$(free_pct)" -ge 15 ] || { echo "disk free below 15%, aborting"; exit 1; }

if [ ! -x "$VENV_DIR/bin/python" ]; then
  python3 -m venv "$VENV_DIR"
  "$VENV_DIR/bin/pip" install -q -r "$HERE/requirements.txt"
fi

exec nice -n 10 ionice -c3 "$VENV_DIR/bin/python" "$HERE/domain_heuristic.py" "$@"
