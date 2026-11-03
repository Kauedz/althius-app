#!/bin/sh
# Constrói a imagem de uma ponte a partir do código da mautrix (AGPL-3.0), sem modificá-lo.
# Uso: ./build-bridge.sh whatsapp|linkedin /caminho/para/o/codigo-da-ponte
# O registro dock.mau.fi, onde a mautrix publica a imagem pronta, nem sempre é alcançável; se for, basta
# trocar `image:` no compose por dock.mau.fi/mautrix/<ponte>:latest.
set -eu
NAME="${1:?informe a ponte: whatsapp ou linkedin}"
SRC="${2:?informe a pasta do código da ponte}"
WORK="$(mktemp -d)"
(cd "$SRC" && tar --exclude=.git -cf - .) | tar -xf - -C "$WORK"
# Um checkout no Windows traz finais de linha CRLF, que quebram o #! dos scripts.
sed -i 's/\r$//' "$WORK"/*.sh
chmod +x "$WORK"/*.sh
docker build -t "althius-mautrix-$NAME:local" "$WORK"
rm -rf "$WORK"
