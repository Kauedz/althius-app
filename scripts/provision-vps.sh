#!/usr/bin/env bash
# Prepara uma VPS nova (Ubuntu 24.04, como root) para rodar a Althius: Docker, Node, firewall, proteção contra
# tentativas de senha, atualizações de segurança e memória de troca. Pode rodar de novo sem estragar nada.
#
#   scp scripts/provision-vps.sh root@IP:/root/ && ssh root@IP 'bash /root/provision-vps.sh'
#   ssh root@IP 'bash /root/provision-vps.sh --lock-ssh'     # depois de testar a entrada por chave
#
# O que ele NÃO faz de propósito: desligar a senha do SSH sem você pedir. Teste a entrada por chave em uma segunda
# sessão e só então rode com --lock-ssh, senão você pode ficar trancado para fora. Veja docs/desenvolvedores/seguranca.md.
set -Eeuo pipefail

lock_ssh=0
[[ "${1:-}" == "--lock-ssh" ]] && lock_ssh=1
export DEBIAN_FRONTEND=noninteractive
say() { printf '\n== %s\n' "$*"; }

if [[ $(id -u) -ne 0 ]]; then
  echo "Rode como root." >&2
  exit 1
fi

say "Pacotes básicos"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg git ufw fail2ban unattended-upgrades

say "Docker (repositório oficial)"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
docker --version
docker compose version

say "Node 22 (para o pnpm matrix:setup e os comandos de operação)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y -qq nodejs
fi
node --version

say "Memória de troca (4 GB), se ainda não houver"
if [[ -z "$(swapon --show --noheadings)" ]]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
swapon --show

say "Firewall: SSH com limite de tentativas, HTTP e HTTPS"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw limit 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,8p'

say "fail2ban e atualizações automáticas de segurança"
systemctl enable --now fail2ban
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
systemctl enable --now unattended-upgrades

say "SSH mais restrito (mantém a entrada por chave)"
mkdir -p /etc/ssh/sshd_config.d
cat > /etc/ssh/sshd_config.d/98-althius-ssh.conf <<'EOF'
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
PermitEmptyPasswords no
EOF
if [[ $lock_ssh -eq 1 ]]; then
  if [[ -s /root/.ssh/authorized_keys ]]; then
    printf 'PasswordAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-althius-lock.conf
    echo "Senha do SSH desligada: só entra com chave."
  else
    echo "Sem chave em /root/.ssh/authorized_keys: NÃO desliguei a senha." >&2
  fi
fi
sshd -t
systemctl reload ssh 2>/dev/null || systemctl reload sshd

say "Pasta da aplicação"
mkdir -p /srv/althius
chmod 755 /srv/althius

say "Pronto. Próximos passos"
cat <<'EOF'
1. Em outra janela, confirme que entra por chave. Depois rode de novo com --lock-ssh.
2. Crie /srv/althius/.env com os segredos (gerados no próprio servidor) e o domínio.
3. scripts/deploy-vps.sh --build-on-server root@IP
Veja docs/desenvolvedores/migrar-vps.md.
EOF
