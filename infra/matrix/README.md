# Matrix local do Althius

Synapse, Postgres e uma ponte `mautrix` por mensageiro (WhatsApp e LinkedIn), em Docker. Os dados e os segredos ficam fora do repositório. As pontes são AGPL-3.0: rodamos sem modificar e separadas do app. Plano: `docs/superpowers/plans/2026-11-03-althius-mensageria-matrix.md`.

## Num computador novo

Precisa de: Docker Desktop aberto, Node, pnpm, o repositório clonado e o `.env` (copie do `.env.example`).

```bash
pnpm matrix:setup
```

Ele faz tudo e pode ser rodado de novo sem estragar nada:

1. Escolhe a pasta de dados: `ALTHIUS_MATRIX_DATA`, ou `~/.althius/matrix` (a antiga `C:/althius-matrix-data` continua valendo, se existir).
2. Cria os segredos uma vez (`secrets.json` na pasta de dados).
3. Obtém a imagem de cada ponte: usa a que já existe, tenta a publicada pela mautrix (`dock.mau.fi`) e, se não houver, clona o código do GitHub e constrói (alguns minutos; precisa de memória livre).
4. Gera as configurações do Synapse e das pontes e o registro de cada uma.
5. Grava as variáveis `MATRIX_*` no `.env` do repositório.
6. Sobe tudo com `docker compose` e espera o Synapse responder.

Depois, reinicie o `pnpm dev` (a API lê o `.env` só ao iniciar) e conecte o WhatsApp e o LinkedIn na tela de Sequências.

## O que não viaja entre computadores

- **As conexões de WhatsApp e LinkedIn** ficam no banco do Matrix daquele computador. Num computador novo é preciso conectar de novo (no WhatsApp, escaneando o QR de novo, como mais um aparelho).
- **Os dados do Althius** (contas, conversas, sequências) ficam no Postgres do próprio app, que não vem com o repositório.
- A pasta de dados e o `.env` nunca vão para o Git.

## Conferir

- Synapse: `curl http://127.0.0.1:8008/_matrix/client/versions`
- Ponte (WhatsApp na porta 29318, LinkedIn na 29341): `GET http://127.0.0.1:29318/_matrix/provision/v3/login/flows?user_id=@alguem:althius.local` com `Authorization: Bearer <provisioningSecret de secrets.json>`.

## Variáveis

`ALTHIUS_MATRIX_DATA` (pasta de dados) e `ALTHIUS_API_URL_FOR_MATRIX` (por onde o Synapse, dentro do Docker, alcança a API; padrão `http://host.docker.internal:3100`, que vale para a porta padrão do `pnpm dev`).
