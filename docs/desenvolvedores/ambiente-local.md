# Ambiente local

## Requisitos

- Node.js **22.22.2 ou mais novo na linha 22**, 24, ou 26+ (`engines` do `package.json`).
- `pnpm` 9.
- Docker (para o Postgres local e para os serviços opcionais).

## Primeira vez

```bash
git clone <seu-fork-do-repositório>
cd althius-app
cp .env.example .env
pnpm install
```

No `.env`, defina:

- `POSTGRES_PASSWORD` e `POSTGRES_APP_PASSWORD` com valores de `openssl rand -hex 16`, e repita-os em `DATABASE_MIGRATION_URL` e `DATABASE_URL`.
- `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` e `SCREEN_PROXY_SECRET` com valores longos e **independentes** entre si.

O app conecta ao banco com o login `althius_app`, **sob segurança por linha**. Veja [Banco de dados](./banco-de-dados.md) e as [funções do banco](../self-host-configuration.md#database-roles).

> **Nunca** versione o `.env` nem cole o conteúdo dele em issues, PRs ou commits.

## Subir tudo

```bash
pnpm dev
```

O `scripts/dev.mjs`:

1. usa o Postgres do `DATABASE_URL` se ele responder; senão sobe um contêiner;
2. aplica as migrações;
3. inicia a API, o worker e o Vite;
4. mostra o endereço, normalmente `http://127.0.0.1:5173`.

Abra, crie uma conta e conecte um modelo. A API recarrega sozinha quando você muda código (`tsx watch`), mas **mudanças de ambiente ou de migração exigem reiniciar** o `pnpm dev`.

### Um banco por branch

O ambiente local pode criar **um banco por branch**, para trabalhar em duas linhas ao mesmo tempo sem misturar dados. Se uma conexão aberta no banco principal impede a cópia, o `pnpm dev` cria um banco vazio e o login falha: feche a conexão e reinicie. Não aponte suítes de teste para o banco do `.env`.

## Comandos do dia a dia

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | Sobe o ambiente local completo. |
| `pnpm lint` | `biome check .`: formatação e regras. |
| `pnpm format` | Aplica as correções automáticas do Biome. |
| `pnpm check` | `tsc` em todos os pacotes (via Turbo). |
| `pnpm test` | Testes unitários (`vitest`). |
| `pnpm db:generate` | Gera o cliente Prisma. |
| `pnpm db:migrate` | Aplica as migrações pendentes. |
| `pnpm --filter @althius/web intl:extract` | Extrai os textos novos para os catálogos de tradução. |
| `pnpm --filter @althius/api cnpj:import` | Importa a base de CNPJ da Receita Federal. |

Para rodar só uma parte: `pnpm exec vitest run --root . apps/web/src/docs`.

> **Memória e `tsc`.** A verificação de tipos de todo o monorepo é pesada. Se faltar memória, rode por pacote (`pnpm --filter @althius/web check`) ou aumente o limite: `NODE_OPTIONS=--max-old-space-size=8192`.

## Serviços opcionais

| Serviço | Como subir |
| --- | --- |
| Voz (Kokoro e Whisper) | `docker compose -f infra/compose/docker-compose.voice.yml up -d`, e `VOICE_SERVER_URL` no `.env`. |
| Modelo de decisão (Laya) | `docker compose -f infra/compose/docker-compose.decide.yml up -d`, e `ALTHIUS_AUTO_REVIEW_PROVIDER=laya`. |
| Computadores dos bots | `pnpm sandbox:build` e `SANDBOX_PROVIDER=docker`. Para desenvolvimento local, `SANDBOX_PROVIDER=desktop`. |
| Pontes de mensageria | `pnpm matrix:setup`. |

> `SANDBOX_PROVIDER=desktop` **só é aceito em desenvolvimento**: a API recusa em produção, porque os comandos do bot rodariam no próprio servidor.

## Migrações

Mudou o `schema.prisma`? Crie a migração e aplique:

```bash
pnpm db:generate
pnpm db:migrate
```

Cada migração precisa **continuar funcionando com o código da versão anterior**, porque no deploy a API antiga e a nova rodam lado a lado por alguns segundos. A regra completa, e a do `-- deferred` para apagar colunas, está em [Banco de dados](./banco-de-dados.md).

## Traduções

Todo texto visível passa pelo Lingui. Depois de mexer em texto:

```bash
pnpm --filter @althius/web intl:extract
```

Preencha o `pt-BR` e **versione os 14 catálogos** (`apps/web/src/locales/*/messages.po`). O teste `i18n-catalog` confere.

## Verificação antes do commit

1. `pnpm lint` e `pnpm check` limpos.
2. Os testes das áreas que você tocou.
3. `git status` e o diff **staged** revisados, sem segredos nem dados reais.
4. Para mudanças de interface, veja a tela no navegador (claro e escuro, e largura de celular).
