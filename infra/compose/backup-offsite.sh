#!/usr/bin/env bash
# Backup diário da Althius para FORA do servidor: o banco do app, o do Matrix, o .env e a configuração do Matrix, tudo
# cifrado com age (só a chave PÚBLICA fica no servidor) e enviado a um bucket S3 (Cloudflare R2, Backblaze B2…).
# Roda pelo timer do systemd instalado por backup-offsite-setup.sh; também pode ser rodado à mão:
#   sudo bash /srv/althius/infra/compose/backup-offsite.sh
# Fica de fora de propósito a base da Receita (cnpj_*): é grande e se refaz com o importador.
# Restauração: docs/desenvolvedores/backup-offsite.md.
set -Eeuo pipefail

APP_DIR="${ALTHIUS_DEPLOY_DIR:-/srv/althius}"
CONF=/etc/althius-backup
# shellcheck disable=SC1091
. "$CONF/config"            # BUCKET=nome-do-bucket, KEEP_DAYS=15
RETENTION_DAYS="${KEEP_DAYS:-15}"
stamp="$(date -u +%Y%m%d-%H%M%S)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

compose=(docker compose --env-file "$APP_DIR/.env" -f "$APP_DIR/infra/compose/docker-compose.prod.yml")
cd "$APP_DIR"

echo "[$stamp] banco do app"
"${compose[@]}" exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "${POSTGRES_DB:-althius}" -Fc -a -n public -T _prisma_migrations -T _deferred_migrations -T "cnpj_*"' \
  > "$work/app.dump"
test -s "$work/app.dump"

if docker inspect althius-matrix-postgres-1 >/dev/null 2>&1; then
  echo "[$stamp] banco do Matrix"
  docker exec althius-matrix-postgres-1 pg_dumpall -U matrix | gzip > "$work/matrix.sql.gz"
  # Configuração e segredos do Matrix (registros, tokens, chaves das pontes), sem os arquivos vivos do Postgres.
  tar czf "$work/matrix-config.tgz" -C /srv/althius-matrix --exclude=./postgres --exclude=./src --exclude=./synapse/media_store . 2>/dev/null || true
fi

# O .env tem a ENCRYPTION_KEY: sem ela o banco restaurado não abre os segredos cifrados.
cp "$APP_DIR/.env" "$work/env"

echo "[$stamp] cifrando e enviando"
out="$work/althius-$stamp.tar.age"
tar cf - -C "$work" app.dump $( [ -f "$work/matrix.sql.gz" ] && echo matrix.sql.gz ) $( [ -f "$work/matrix-config.tgz" ] && echo matrix-config.tgz ) env \
  | age -R "$CONF/recipient.txt" > "$out"
test -s "$out"
rclone copyto "$out" "r2:$BUCKET/daily/althius-$stamp.tar.age" --s3-no-check-bucket

# Confere que chegou com o tamanho certo e apaga o que passou do prazo.
size_local="$(stat -c %s "$out")"
size_remote="$(rclone size "r2:$BUCKET/daily/althius-$stamp.tar.age" --json | sed -E 's/.*"bytes":([0-9]+).*/\1/')"
if [ "$size_local" != "$size_remote" ]; then
  echo "ERRO: o arquivo enviado tem $size_remote bytes e o local $size_local" >&2
  exit 1
fi
rclone delete "r2:$BUCKET/daily" --min-age "${RETENTION_DAYS}d" --s3-no-check-bucket
echo "[$stamp] backup ok: $size_local bytes (guarda ${RETENTION_DAYS} dias)"
