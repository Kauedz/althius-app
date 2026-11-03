#!/bin/sh
# Constrói a imagem da ponte do WhatsApp a partir do código da mautrix-whatsapp (AGPL-3.0), sem modificá-lo.
# Uso: ./build-bridge.sh /caminho/para/mautrix-whatsapp
# O registro dock.mau.fi, onde a mautrix publica a imagem pronta, nem sempre é alcançável; se for, basta
# trocar `image:` no compose por dock.mau.fi/mautrix/whatsapp:latest.
set -eu
SRC="${1:?informe a pasta do código da mautrix-whatsapp}"
WORK="$(mktemp -d)"
(cd "$SRC" && tar --exclude=.git -cf - .) | tar -xf - -C "$WORK"
# Um checkout no Windows traz finais de linha CRLF, que quebram o #! dos scripts.
sed -i 's/\r$//' "$WORK"/*.sh
chmod +x "$WORK"/*.sh
docker build -t althius-mautrix-whatsapp:local "$WORK"
rm -rf "$WORK"
