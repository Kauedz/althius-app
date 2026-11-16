# Estrutura do repositório

Monorepo **pnpm** com **Turborepo**. Node 22.22+ (linha 22), 24 ou 26+, e `pnpm` 9. Quem formata e lê o código é o **Biome** (`pnpm lint`, `pnpm format`).

## Aplicativos (`apps/`)

| Pasta | Pacote | O que é |
| --- | --- | --- |
| `apps/api` | `@althius/api` | API HTTP (Hono) com o roteador oRPC. Também traz os comandos de operação em `src/cli`: migrar o banco, criar o primeiro dono, diagnósticos e a importação da base da Receita (`cnpj:import`). |
| `apps/worker` | `@althius/worker` | Processo de segundo plano (Graphile Worker): rotinas, envio de sequências, reconciliações, atualização da base de CNPJ. |
| `apps/web` | `@althius/web` | App web em React 19 e Vite, com Lingui para traduções. Hospedado também pelo Electron. Contém a **central de ajuda** em `src/docs`. |
| `apps/desktop` | `@althius/desktop` | App de desktop (Electron). |
| `apps/mobile` | `@althius/mobile` | App móvel (Expo Router, Expo UI). |
| `apps/www` | `@althius/www` | Site de marketing (Astro). |

## Pacotes (`packages/`)

| Pacote | Responsabilidade |
| --- | --- |
| `@althius/contracts` | Esquemas (Zod) e tipos compartilhados entre cliente e servidor: o contrato da API. |
| `@althius/core` | Regras de domínio puras e reutilizáveis: menções do campo de mensagem, calendário de sequências, catálogo de sinais, curadoria de conectores, cron, cores e formas dos bots, entre outras. |
| `@althius/db` | Prisma 7, repositórios, segurança por linha, migrações e a lógica de dados. |
| `@althius/auth` | Configuração do Better Auth e e-mails transacionais. |
| `@althius/adapter-kit` | **Interfaces neutras** de fornecedor (modelos, computadores, voz, mensageria, pagamentos, mídia…), tipos de erro e o registro de adaptadores. |
| `@althius/adapters` | **Implementações** das interfaces, o executor de bots, as ferramentas dos bots, os importadores e os clientes de fornecedores. |
| `@althius/memory` | Provedores de memória (arquivo local e serviços externos opcionais). |
| `@althius/chat-ui` | Renderização de Markdown do chat para web e nativo. |
| `@althius/ui-web` | Componentes web (shadcn/ui sobre Base UI, vendorizados) e o avatar dos bots. |
| `@althius/ui-tokens` | **Tokens de cor** semânticos, com uma fonte TypeScript que gera o `tokens.css`. |
| `@althius/logging` | Logger estruturado e telemetria. |
| `@althius/testkit` | Emuladores, harnesses e ferramentas de teste e verificação. |

## Regras de dependência

- `contracts` e `core` não dependem de nenhum app nem de fornecedores.
- `adapter-kit` define as interfaces; só `adapters` e as **raízes de composição** (`apps/api`, `apps/worker`) conhecem implementações concretas.
- O SDK, a configuração e a tradução de um fornecedor ficam **apenas em adaptadores**.
- Apps não importam de outros apps.

## Outras pastas

| Pasta | Conteúdo |
| --- | --- |
| `infra/compose` | Compose de desenvolvimento e produção, Dockerfile do app, Caddy, scripts de instalação, backup e endurecimento do host. |
| `infra/voice` | Servidor de voz aberto (Kokoro para falar, Whisper para transcrever). |
| `infra/decide` | Servidor do modelo de decisão aberto (Laya) para o modo Auto das aprovações. |
| `infra/matrix` | Synapse e pontes para WhatsApp e LinkedIn. |
| `infra/sandboxes` | Imagens dos computadores dos bots. |
| `scripts` | `dev.mjs` (ambiente local), `deploy-vps.sh`, backup e restauração. |
| `docs` | Documentação. Este guia está em `docs/desenvolvedores`. |
| `examples`, `patches`, `data` | Exemplos, correções de dependências e dados auxiliares. |

## Onde mexer para…

| Quero… | Comece por |
| --- | --- |
| Uma nova tela | `apps/web/src/pages`, usando componentes de `packages/ui-web` e os tokens. |
| Um novo campo ou regra de API | `packages/contracts` (contrato), `apps/api/src/routes` (rota) e `packages/db` (dados). |
| Uma nova ferramenta de bot | `packages/adapters/src` (a ferramenta) e o texto dela em `apps/web/src/lib/builtin-tool-text.ts`. |
| Um novo provedor | `packages/adapter-kit` (se faltar a interface) e `packages/adapters` (o adaptador). Veja [Adaptadores](./adaptadores.md). |
| Um novo sinal | `packages/core/src/signal-catalog`. |
| Uma página do guia do usuário | `apps/web/src/docs/content`. Veja [Central de ajuda](./central-de-ajuda.md). |
