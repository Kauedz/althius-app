#!/usr/bin/env bash
# Configura o backup diário para fora do servidor (infra/compose/backup-offsite.sh). Roda UMA vez, na VPS, como root,
# NUM TERMINAL SEU (ele pergunta as chaves do bucket com a digitação escondida, então nada passa por chat):
#
#   ssh -t -i <sua-chave> root@IP 'bash /srv/althius/infra/compose/backup-offsite-setup.sh'
#
# Você precisa antes de um bucket e uma chave de acesso com leitura e escrita nele (Cloudflare R2: R2 → criar bucket →
# "Gerenciar tokens de API do R2" → Object Read & Write só nesse bucket).
# Pode rodar de novo para trocar as chaves; a chave de cifragem é criada só na primeira vez.
set -Eeuo pipefail

if [[ $(id -u) -ne 0 ]]; then echo "Rode como root." >&2; exit 1; fi
export DEBIAN_FRONTEND=noninteractive
CONF=/etc/althius-backup
APP_DIR="${ALTHIUS_DEPLOY_DIR:-/srv/althius}"

echo "== instalando age e rclone"
apt-get update -qq
apt-get install -y -qq age rclone

mkdir -p "$CONF"
chmod 700 "$CONF"

echo "== chave de cifragem"
if [[ ! -s "$CONF/recipient.txt" ]]; then
  key="$(mktemp)"
  age-keygen -o "$key" 2> "$CONF/keygen.log"
  grep -o 'age1[a-z0-9]*' "$CONF/keygen.log" | head -1 > "$CONF/recipient.txt"
  rm -f "$CONF/keygen.log"
  cat <<'EOF'

>>> GUARDE AGORA A CHAVE PRIVADA no seu gerenciador de senhas. Sem ela os backups NÃO abrem, e o servidor não a
>>> guarda depois daqui. Copie as linhas abaixo (começam com AGE-SECRET-KEY-) para um item novo, com o nome
>>> "Althius backup (chave age)".

EOF
  cat "$key"
  echo
  read -r -p "Digite SALVEI quando a chave estiver guardada: " confirm
  if [[ "$confirm" != "SALVEI" ]]; then
    shred -u "$key"
    rm -f "$CONF/recipient.txt"
    echo "Não confirmado: apaguei a chave nova. Rode o script de novo." >&2
    exit 1
  fi
  shred -u "$key"
  clear || true
else
  echo "Já existe (a chave privada nunca ficou aqui)."
fi

echo "== acesso ao bucket"
read -r -p "ID da conta Cloudflare (ou o endereço completo https://....r2.cloudflarestorage.com): " account
read -r -p "Nome do bucket: " bucket
read -r -p "Access Key ID: " access
read -r -s -p "Secret Access Key (não aparece ao digitar): " secret
echo
if [[ "$account" == https://* ]]; then endpoint="$account"; else endpoint="https://${account}.r2.cloudflarestorage.com"; fi

mkdir -p /root/.config/rclone
umask 077
cat > /root/.config/rclone/rclone.conf <<EOF
[r2]
type = s3
provider = Cloudflare
access_key_id = $access
secret_access_key = $secret
endpoint = $endpoint
acl = private
no_check_bucket = true
EOF
chmod 600 /root/.config/rclone/rclone.conf
unset secret access

printf 'BUCKET=%s\nKEEP_DAYS=15\n' "$bucket" > "$CONF/config"
chmod 600 "$CONF/config"

echo "== testando o acesso ao bucket"
echo teste > /tmp/althius-teste.txt
rclone copyto /tmp/althius-teste.txt "r2:$bucket/teste.txt" --s3-no-check-bucket
rclone deletefile "r2:$bucket/teste.txt" --s3-no-check-bucket
rm -f /tmp/althius-teste.txt
echo "Acesso ao bucket ok."

echo "== agendando (todos os dias às 03:30 UTC, 00:30 em Brasília)"
cat > /etc/systemd/system/althius-backup.service <<EOF
[Unit]
Description=Backup da Althius para fora do servidor
After=docker.service

[Service]
Type=oneshot
ExecStart=/bin/bash $APP_DIR/infra/compose/backup-offsite.sh
EOF
cat > /etc/systemd/system/althius-backup.timer <<'EOF'
[Unit]
Description=Backup diário da Althius

[Timer]
OnCalendar=*-*-* 03:30:00 UTC
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now althius-backup.timer

echo "== primeiro backup agora"
bash "$APP_DIR/infra/compose/backup-offsite.sh"
echo
rclone lsl "r2:$bucket/daily" --s3-no-check-bucket | tail -3
echo
systemctl list-timers althius-backup.timer --no-pager | head -3
echo "Pronto. Veja docs/desenvolvedores/backup-offsite.md para restaurar."
