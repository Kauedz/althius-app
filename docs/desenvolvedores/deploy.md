# Deploy

Este documento resume como o Althius vai para um servidor. Os guias completos, em inglês, são [`self-host-production.md`](../self-host-production.md), [`computers-on-vps.md`](../computers-on-vps.md), [`self-host-backups.md`](../self-host-backups.md) e [`self-host-upgrading.md`](../self-host-upgrading.md).

## A pilha de produção

`infra/compose/docker-compose.prod.yml` sobe:

| Serviço | Papel |
| --- | --- |
| `postgres` | Banco de dados. |
| `migrate` | Aplica as migrações e sai (respeitando as `-- deferred`). |
| `api` | A API (`apps/api`). |
| `worker` | O worker (`apps/worker`). |
| `web` | Os arquivos estáticos do app. |
| `searxng` | Metabuscador interno da descoberta (sem porta pública nem rota no Caddy). |
| `caddy` | Proxy reverso com **HTTPS automático**. |

Perfis opcionais: `pitr` (restauração para um ponto no tempo) e `updater` (atualização automática).

O app é construído em **uma imagem única**, `infra/compose/Dockerfile`, publicada como `ghcr.io/<dono>/<repositorio>/app` e escolhida por `ALTHIUS_IMAGE_TAG`. A `api`, o `worker` e o `web` usam a mesma imagem com comandos diferentes.

## Configuração

O servidor lê um `.env` na pasta de instalação (por exemplo `/srv/althius`). **Nunca** o versione. O mínimo:

```env
NODE_ENV=production
ALTHIUS_HOST=app.seudominio.com
BETTER_AUTH_URL=https://app.seudominio.com
WEB_ORIGIN=https://app.seudominio.com
API_URL=https://app.seudominio.com
POSTGRES_PASSWORD=<gere>
POSTGRES_APP_PASSWORD=<gere>
BETTER_AUTH_SECRET=<gere>
ENCRYPTION_KEY=<gere>
SCREEN_PROXY_SECRET=<gere>
SANDBOX_SUPERVISOR_TOKEN=<gere>
SANDBOX_PROVIDER=none          # ou docker / e2b / daytona
SIGNUP_ALLOWLIST=voce@exemplo.com
ALTHIUS_ADMIN_EMAILS=voce@exemplo.com
```

Gere cada segredo com `openssl rand -hex 32` **no próprio servidor**, e guarde a `ENCRYPTION_KEY` em um **backup separado**: sem ela os dados cifrados não abrem. O domínio precisa apontar para o servidor (registro A) antes de subir, para o Caddy obter o certificado.

Para e-mails (convites e redefinição de senha), configure `EMAIL_PROVIDER`, `EMAIL_API_KEY` e `EMAIL_FROM` (por exemplo, com o Resend). Para os computadores dos bots, veja [`computers-on-vps.md`](../computers-on-vps.md). Para voz e o modelo de decisão, `docker-compose.voice.yml` e `docker-compose.decide.yml`.

## Atualizar um servidor a partir do seu computador

`scripts/deploy-vps.sh` atualiza uma VPS **sem depender de Actions**:

```bash
scripts/deploy-vps.sh <usuario@host> [caminho-da-chave-ssh]
```

Ele:

1. exige a **árvore de trabalho limpa** (tudo commitado);
2. **constrói a imagem** localmente a partir do commit atual;
3. envia o **código** (`git archive`) para o servidor;
4. envia a **imagem** (`docker save` → `docker load`);
5. roda `docker compose up -d --wait --pull never` com o arquivo de produção.

O `.env` do servidor **não é tocado**. Antes da primeira vez, o servidor precisa ter Docker, o `.env` e o domínio apontado. Como o Compose roda com `--pull never`, as imagens base (`postgres` e `caddy`) precisam estar baixadas no servidor.

## Atualizar com o CI

O workflow `publish-server-image.yml` publica a imagem, e o job de deploy do `ci.yml` só roda quando `PRODUCTION_DEPLOY_ENABLED` e os segredos `PRODUCTION_SSH_*` estão configurados. Sem eles, use o script acima.

## Migrações no deploy

A API **antiga** e a **nova** rodam lado a lado por alguns segundos depois das migrações. Toda migração precisa funcionar com o código anterior. Para apagar uma coluna ou tabela use `-- deferred`. Veja [Banco de dados](./banco-de-dados.md).

## Backup

- Backup lógico: `scripts/backup.sh` e `scripts/restore.sh`, e `infra/compose/backup-prod.sh`.
- Ponto no tempo (PITR): perfil `pitr`.
- Faça **ensaios de restauração** (`backup-drill.sh`).
- Guarde cópias **fora do servidor**: um backup no mesmo disco não protege contra a perda da máquina. O roteiro pronto está em [Backup para fora do servidor](./backup-offsite.md).
- Para **copiar dados entre servidores**, veja a seção de cópia de dados em [Banco de dados](./banco-de-dados.md).

## Dimensionamento

| Carga | Memória de referência |
| --- | --- |
| Pilha base (Postgres, API, worker, web, Caddy) | cerca de 4 GB e 2 vCPU |
| Cada computador de bot **ativo** | 1,5 a 2 GB e 0,5 a 1 vCPU |
| Voz aberta (Kokoro e Whisper) | cerca de 1 a 1,5 GB |
| Modelo de decisão (Laya) | cerca de 2 a 3 GB |
| Base de CNPJ completa | cerca de 13 GB de disco |

Planeje a memória pelos computadores **ativos ao mesmo tempo**, e não por conta. Computadores parados só ocupam disco. Uma máquina de 1 processador e 4 GB roda a pilha base, mas **sem** computadores, voz, modelo de decisão nem importações grandes.

## Endurecimento do servidor

Veja [Segurança](./seguranca.md). Resumo: login só por chave, firewall (22, 80, 443), limite de tentativas no SSH, `fail2ban`, atualizações automáticas e **uma única chave autorizada** para cada pessoa ou automação.

## Rollback

Reaplique uma imagem anterior alterando `ALTHIUS_IMAGE_TAG` (e `ALTHIUS_IMAGE_TAG_PREVIOUS`). Migrações `-- deferred` existem para que voltar **uma** versão seja seguro.
