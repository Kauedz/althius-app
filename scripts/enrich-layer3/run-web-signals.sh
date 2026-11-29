#!/usr/bin/env bash
# Populates company_web_signals using the shared Layer 3 venv under nice/ionice.
#
# Usage:
#   run-web-signals.sh --mode rank --signals-jsonl /root/enrichment-state/l3-signals.jsonl
#   run-web-signals.sh --mode tech --concurrency 40 --batch-size 400 --state-file /root/enrichment-state/web-signals-tech.json
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
VENV_DIR="${ALTHIUS_L3_VENV:-/tmp/althius-l3-venv}"

free_pct() { df -P / | awk 'NR==2 {printf "%d", ($4*100)/$2}'; }
[ "$(free_pct)" -ge 15 ] || { echo "disk free below 15%, aborting"; exit 1; }

if [ ! -x "$VENV_DIR/bin/python" ]; then
  python3 -m venv "$VENV_DIR"
  "$VENV_DIR/bin/pip" install -q -r "$HERE/requirements.txt"
fi

exec nice -n 10 ionice -c3 "$VENV_DIR/bin/python" "$HERE/web_signals.py" "$@"
