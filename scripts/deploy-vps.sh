#!/usr/bin/env bash
# Atualiza a Althius em uma VPS a partir deste computador, sem depender das Actions do GitHub.
#
#   scripts/deploy-vps.sh <usuario@host> [caminho-da-chave-ssh]
#   scripts/deploy-vps.sh --build-on-server <usuario@host> [caminho-da-chave-ssh]
#
# Por padrão constrói a imagem do app aqui (precisa do Docker local), envia o código e a imagem pela conexão SSH e
# reinicia a pilha de produção em /srv/althius. Com --build-on-server, envia só o código e a imagem é construída na
# própria VPS: serve quando o Docker deste computador não está disponível, e a VPS precisa de memória para isso
# (a compilação do app usa vários GB).
# O .env da VPS não é tocado. Quais arquivos do Compose entram (voz, Laya, computadores dos bots) vem do .env da VPS,
# por infra/compose/compose-files.sh. Antes da primeira vez, veja docs/desenvolvedores/migrar-vps.md.
set -Eeuo pipefail

build_on_server=0
if [[ "${1:-}" == "--build-on-server" ]]; then
  build_on_server=1
  shift
fi

target="${1:?uso: scripts/deploy-vps.sh [--build-on-server] <usuario@host> [chave-ssh]}"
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

if [[ $build_on_server -eq 0 ]]; then
  echo "1/4 construindo a imagem de ${sha:0:9} aqui"
  docker build -f infra/compose/Dockerfile --build-arg "GIT_SHA=$sha" -t "$image:local" .
fi

echo "2/4 enviando o código"
git archive HEAD | "${ssh_cmd[@]}" 'mkdir -p /srv/althius && tar -x -C /srv/althius'

# As imagens de terceiros (Postgres, Caddy…) precisam estar na VPS: a pilha sobe com --pull never.
"${ssh_cmd[@]}" 'cd /srv/althius && files=$(bash infra/compose/compose-files.sh .env) &&
  docker compose --env-file .env $files config --images | grep -viE "althius|ghcr.io/kauedz" | sort -u | xargs -r -n1 docker pull'

if [[ $build_on_server -eq 1 ]]; then
  echo "3/4 construindo a imagem na VPS (leva vários minutos)"
  "${ssh_cmd[@]}" "cd /srv/althius && docker build -f infra/compose/Dockerfile --build-arg GIT_SHA=$sha -t $image:local ."
else
  echo "3/4 enviando a imagem"
  docker save "$image:local" | gzip -1 | "${ssh_cmd[@]}" 'gunzip | docker load'
fi

echo "4/4 reiniciando a pilha"
"${ssh_cmd[@]}" 'cd /srv/althius &&
  files=$(bash infra/compose/compose-files.sh .env) &&
  docker compose --env-file .env $files up -d --wait --pull never'

echo "Pronto: ${sha:0:9} no ar em $target"
