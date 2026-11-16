# API

`apps/api` é uma aplicação **Hono** com o roteador **oRPC**. A raiz de composição está em `apps/api/src/index.ts` (sobe o processo), `app.ts` (monta o Hono e as rotas HTTP) e `router.ts` (o roteador oRPC, com todas as dependências injetadas).

## Endereços

| Caminho | O que é |
| --- | --- |
| `/rpc/*` | O roteador oRPC: tudo o que os clientes chamam. |
| `/api/auth/*` | Better Auth: login, cadastro, sessão, passkeys, redefinição de senha. |
| `/health` | Verificação de saúde (usada por contêineres e balanceadores). |
| `/api/v1/unipile/webhook` | Webhook do Unipile (assinatura HMAC). |
| Webhooks de mensageria e cobrança | `messaging-webhook.ts`, `billing-webhook.ts`, `github-webhook.ts`, `matrix-appservice.ts`. |
| MCP de leitura para assistentes | `assistant-access.ts`: Claude, ChatGPT e outros leem contas e anotações, **somente leitura**. |

## Como uma chamada é tratada

1. **Sessão**: o cookie é validado pelo Better Auth. Sem sessão, rotas protegidas respondem **401**.
2. **Contexto do espaço**: a rota resolve o espaço e o papel do usuário (proprietário, admin, membro).
3. **Entrada**: validada pelos **esquemas Zod de `@althius/contracts`**. O contrato é compartilhado com o cliente.
4. **Execução em contexto de inquilino**: o acesso a dados roda em `runAsTenant`. Veja [Banco de dados](./banco-de-dados.md).
5. **Erros**: viram erros tipados do oRPC (`FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`…), com mensagens que o cliente traduz.

## Onde ficam as rotas

As rotas ficam em `apps/api/src/routes`, uma por assunto: `bots`, `threads`, `routines`, `models`, `memory`, `messaging`, `computer`, `connections`, `crm`, `discovery`, `target-accounts`, `target-sequences`, `sender-accounts`, `signals-setup`, `approvals`, `boards`, `payment-wallet`, `spaces`, `mcp`, entre outras. O código compartilhado entre elas está em `routes/shared.ts`.

Para adicionar uma rota:

1. Defina o **contrato** (entrada e saída) em `packages/contracts`.
2. Escreva a rota em `apps/api/src/routes/<assunto>.ts`, usando o repositório de `packages/db`.
3. Registre-a no `router.ts`.
4. Escreva o teste ao lado (`<arquivo>.test.ts`).
5. Use no cliente pelo `rpc` de `apps/web/src/lib/rpc`.

> A **API é dona da validação, da autorização e das tentativas**. O cliente só expressa intenção. Não coloque regra de negócio no front-end.

## Administração

Operadores são identificados por `ALTHIUS_ADMIN_EMAILS` **e** e-mail verificado. As rotas administrativas passam por `requireAdminAccess` e respondem **403 "Admins only"** a quem não é operador. O cliente redireciona esses usuários de volta ao app.

Cadastro:

- `SIGNUPS_ENABLED` e `SIGNUP_ALLOWLIST` (e-mails ou `@domínios`) restringem quem cria conta (erro `EMAIL_NOT_ALLOWED`).
- `SIGNUP_APPROVED_ONLY=true` liga o modo "só aprovados": convidados não aprovados entram em uma fila.

## Variáveis de ambiente

O mapeamento está em `apps/api/src/env.ts`, e a referência completa em [`self-host-configuration.md`](../self-host-configuration.md). Em geral:

- **Nunca** crie variáveis específicas de um provedor ou modelo quando a **conexão genérica** (provedor compatível com OpenAI, por exemplo) expressa o comportamento.
- `SANDBOX_PROVIDER` aceita `docker`, `e2b`, `daytona` e outros adaptadores, `none` (sem computadores) e `desktop` (só em desenvolvimento).
- `EMAIL_PROVIDER` e `EMAIL_API_KEY` configuram os e-mails transacionais (convites, redefinição).

## Comandos de operação (`src/cli`)

| Comando | O que faz |
| --- | --- |
| `migrate-database` | Aplica migrações, respeitando as `-- deferred`. |
| `bootstrap-owner` | Cria o primeiro dono. |
| `diagnostics` | Verifica configuração, conexões e dependências. |
| `shared-storage` | Operações do armazenamento compartilhado. |
| `import-cnpj-base` | Importa a base da Receita Federal. |

Na imagem de produção eles estão compilados em `apps/api/dist/cli/*.js` e rodam com `node`.
