#!/usr/bin/env bash
# Atualiza a Althius em uma VPS a partir deste computador, sem depender das Actions do GitHub.
#
#   scripts/deploy-vps.sh <usuario@host> [caminho-da-chave-ssh]
#
# Constrói a imagem do app aqui, envia o código e a imagem pela conexão SSH e reinicia a pilha de
# produção (infra/compose/docker-compose.prod.yml) em /srv/althius. O .env da VPS não é tocado.
# Antes da primeira vez, a VPS precisa ter Docker, o .env em /srv/althius e o domínio apontado
# (docs/self-host-production.md).
set -Eeuo pipefail

target="${1:?uso: scripts/deploy-vps.sh <usuario@host> [chave-ssh]}"
key="${2:-$HOME/.ssh/althius_vps}"
repo="$(git rev-parse --show-toplevel)"
cd "$repo"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "A árvore de trabalho tem mudanças não commitadas; commite antes de enviar." >&2
  exit 1
fi

sha="$(git rev-parse HEAD)"
image="ghcr.io/kauedz/althius-app/app"
ssh_cmd=(ssh -i "$key" -o BatchMode=yes -o IdentitiesOnly=yes -o ServerAliveInterval=20 "$target")

echo "1/4 construindo a imagem de ${sha:0:9}"
docker build -f infra/compose/Dockerfile --build-arg "GIT_SHA=$sha" -t "$image:local" .

echo "2/4 enviando o código"
git archive HEAD | "${ssh_cmd[@]}" 'mkdir -p /srv/althius && tar -x -C /srv/althius'

echo "3/4 enviando a imagem"
docker save "$image:local" | gzip -1 | "${ssh_cmd[@]}" 'gunzip | docker load'

echo "4/4 reiniciando a pilha"
# A VPS com o servidor de voz ligado (VOICE_SERVER_URL=http://voice...) sobe junto com a pilha.
"${ssh_cmd[@]}" 'cd /srv/althius && files="-f infra/compose/docker-compose.prod.yml" &&
  if grep -q "^VOICE_SERVER_URL=http://voice" .env; then
    files="$files -f infra/compose/docker-compose.voice.yml -f infra/compose/docker-compose.voice-prod.yml"
  fi &&
  docker compose --env-file .env $files up -d --wait --pull never'

echo "Pronto: ${sha:0:9} no ar em $target"
