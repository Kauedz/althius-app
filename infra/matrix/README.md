# Matrix local do Althius

Synapse, Postgres e uma ponte `mautrix` por mensageiro, em Docker. Os dados e os segredos ficam fora do repositório, em `ALTHIUS_MATRIX_DATA` (padrão `C:/althius-matrix-data`).

As pontes são AGPL-3.0: rodamos sem modificar e separadas do app. Plano: `docs/superpowers/plans/2026-11-03-althius-mensageria-matrix.md`.

## Primeira vez

1. Imagem da ponte (o registro `dock.mau.fi` nem sempre é alcançável, então construímos do código):
   `./build-bridge.sh whatsapp /caminho/para/mautrix-whatsapp` e `./build-bridge.sh linkedin /caminho/para/mautrix-linkedin`
2. Configurações iniciais, uma vez:
   - Synapse: `docker run --rm -v C:/althius-matrix-data/synapse:/data -e SYNAPSE_SERVER_NAME=althius.local -e SYNAPSE_REPORT_STATS=no matrixdotorg/synapse:latest generate`
   - Cada ponte (`whatsapp`, `linkedin`): `docker run --rm -v C:/althius-matrix-data/<ponte>:/data althius-mautrix-<ponte>:local` (copia o `config.yaml`); `node setup.mjs`; rode a ponte de novo para gerar `registration.yaml`; `node setup.mjs` outra vez. Depois reinicie o Synapse para ele ler o registro novo.
3. Subir: `docker compose --env-file C:/althius-matrix-data/.env up -d`

## Conferir

- Synapse: `curl http://127.0.0.1:8008/_matrix/client/versions`
- Ponte (WhatsApp na porta 29318, LinkedIn na 29341): `GET http://127.0.0.1:29318/_matrix/provision/v3/login/flows?user_id=@alguem:althius.local` com `Authorization: Bearer <provisioningSecret de secrets.json>` devolve os fluxos `qr` e `phone`.
