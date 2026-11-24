#!/usr/bin/env bash
# Prints the `-f` arguments of this server's Compose stack, chosen from what its .env turns on, so a deploy, a
# restart and a person typing the command all use the same files.
#
#   files=$(bash infra/compose/compose-files.sh .env)
#   docker compose --env-file .env $files up -d --wait --pull never
#
# Run it from the folder that holds `infra/` (for example /srv/althius). What each marker in .env adds:
#   SANDBOX_PROVIDER=docker                bot computers on this server (docker-compose.prod.docker.yml)
#   VOICE_SERVER_URL=http://voice…         the voice server, on the app network (voice + voice-prod)
#   ALTHIUS_LAYA_URL=http://decide…        the decision server, on the app network (decide + decide-prod)
#   FIRECRAWL_BASE_URL=http://firecrawl…   self-hosted Firecrawl stack, on the app network (firecrawl + firecrawl-prod)
# The Matrix stack (infra/matrix) is its own Compose project and starts with `pnpm matrix:setup`.
set -euo pipefail

env_file="${1:-.env}"
dir="infra/compose"
files="-f $dir/docker-compose.prod.yml"

has() { [ -f "$env_file" ] && grep -qE "$1" "$env_file"; }

if has '^SANDBOX_PROVIDER=docker'; then
  files="$files -f $dir/docker-compose.prod.docker.yml"
fi
if has '^VOICE_SERVER_URL=http://voice'; then
  files="$files -f $dir/docker-compose.voice.yml -f $dir/docker-compose.voice-prod.yml"
fi
if has '^ALTHIUS_LAYA_URL=http://decide'; then
  files="$files -f $dir/docker-compose.decide.yml -f $dir/docker-compose.decide-prod.yml"
fi
if has '^FIRECRAWL_BASE_URL=http://firecrawl'; then
  files="$files -f $dir/docker-compose.firecrawl.yml -f $dir/docker-compose.firecrawl-prod.yml"
fi

echo "$files"
