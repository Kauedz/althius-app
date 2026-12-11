# Procedência: motor de workflows do OpenBot

Fonte: `nightly-labs/openbot` @ `526becc3d853c291994f31ed46cdc12ebf694999`.
"% literal" = linhas idênticas ao arquivo de origem (diff linha a linha, na ordem), dividido pelas linhas da cópia.

## Motor e armazenamentos (copiados literalmente, mesmos nomes e estrutura)

| Copiado do OpenBot | Destino no Althius | % literal |
|---|---|---|
| src/backend/workflows/workflows.ts | packages/openbot-workflow-engine/src/backend/workflows/workflows.ts | 100% |
| src/backend/workflows/workflow-walk.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-walk.ts | 100% |
| src/backend/workflows/workflow-answers.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-answers.ts | 100% |
| src/backend/workflows/workflow-triggers.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-triggers.ts | 100% |
| src/backend/workflows/workflow-store.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-store.ts | 100% |
| src/backend/workflows/workflow-run-store.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-run-store.ts | 100% |
| src/backend/workflows/workflow-transaction.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-transaction.ts | 100% |
| src/backend/workflows/workflow-graph.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-graph.ts | 100% |
| src/backend/workflows/workflow-github-store.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-github-store.ts | 100% |
| src/backend/workflows/workflow-github-api.ts | packages/openbot-workflow-engine/src/backend/workflows/workflow-github-api.ts | 100% |
| src/backend/workflows/github-matching.ts | packages/openbot-workflow-engine/src/backend/workflows/github-matching.ts | 100% |
| src/backend/workflows/github-output.ts | packages/openbot-workflow-engine/src/backend/workflows/github-output.ts | 100% |
| src/backend/workflows/discord-matching.ts | packages/openbot-workflow-engine/src/backend/workflows/discord-matching.ts | 100% |
| src/backend/workflows/telegram-matching.ts | packages/openbot-workflow-engine/src/backend/workflows/telegram-matching.ts | 100% |
| src/backend/workflows/slack-matching.ts | packages/openbot-workflow-engine/src/backend/workflows/slack-matching.ts | 100% |

Total do motor: 15 arquivos, 6.388 linhas, 100% literais.

## Auxiliares que o motor importa (copiados inteiros)

| Copiado do OpenBot | Destino | % literal |
|---|---|---|
| src/backend/coalesced-passes.ts | src/backend/coalesced-passes.ts | 100% |
| src/backend/structured-output.ts | src/backend/structured-output.ts | 100% |
| src/backend/webhook-trigger.ts | src/backend/webhook-trigger.ts | 100% |
| src/backend/database/sqlite-transaction.ts | src/backend/database/sqlite-transaction.ts | 100% |
| src/backend/database/database-rows.ts | src/backend/database/database-rows.ts | 98,9% (sem `decodeConversationMessageJson`) |
| packages/contracts/src/ipc-workflows.ts e ipc-workflow-*.ts (9 arquivos) | packages/openbot-contracts/src/ | 100% |
| packages/contracts/src/{attachment-files,billing,credits,input-limits,ipc-routines,runtime-values}.ts | packages/openbot-contracts/src/ | 100% |
| packages/contracts/src/ipc-events.ts | packages/openbot-contracts/src/ipc-events.ts | 99,4% (constante `API_KEY_NAME_PATTERN` trazida de ipc-vault) |
| packages/i18n/src/* + messages/<idioma>/{source,error,status} | packages/openbot-i18n/src/ | 100% (locale.ts 99%: um import redirecionado) |
| packages/logging/src/{index,identifiers}.ts | packages/openbot-logging/src/ | 100% |
| packages/team-client/src/routine-schedule.ts | packages/openbot-team-client/src/routine-schedule.ts | 100% |

## Recortes (só o símbolo que o motor usa; cabeçalho diz de onde veio)

| Copiado do OpenBot | Destino | Observação |
|---|---|---|
| src/backend/openbot-database.ts | src/backend/openbot-database.ts | só a interface `connection` |
| src/backend/routine-store.ts | src/backend/routine-store.ts | só o tipo `ReceivedWebhookEvent` |
| src/backend/routine-timer.ts | src/backend/routine-timer.ts | só `RoutineDueSource` |
| src/backend/agent/delivery-content.ts | src/backend/agent/delivery-content.ts | `routineLocalTime` |
| src/backend/agent/routine-quiet-runs.ts | src/backend/agent/routine-quiet-runs.ts | marcadores e `isNoUpdateAnswer` |
| src/backend/routine-results/routine-results.ts | src/backend/routine-results/routine-results.ts | `resultText` |
| src/backend/webhook-route-store.ts | src/backend/webhook-route-store.ts | `webhookReceiptCutoff` |
| src/backend/messaging/messaging-threads.ts (+ messaging-types.ts InboundFile) | src/backend/messaging/messaging-threads.ts | tipos de envio/menção/falha |
| src/backend/agent-client.ts + packages/contracts/src/agent-providers.ts | src/backend/agent-client.ts, packages/openbot-contracts/src/agent-providers.ts | `AgentProvider` |
| packages/contracts/src/ipc-agent-events.ts, ipc-agent-status.ts, ipc-queue.ts | packages/openbot-contracts/src/ipc-agent-events.ts | `AgentEvent` (só `type`), `DEFAULT_PROVIDER_ACCOUNT_ID`, `QueueDeliveryStatus` |
| packages/contracts/src/ipc-agent-identity.ts | packages/openbot-contracts/src/ipc-agent-identity.ts | `AGENT_REASONING_EFFORTS`, `isReasoningEffort` |
| packages/contracts/src/ipc.ts (barrel) | packages/openbot-contracts/src/ipc.ts | barrel reduzido aos contratos de workflow |
| packages/contracts/src/signal-protocol/github-route.ts | packages/openbot-contracts/src/signal-protocol/github-route.ts | `GITHUB_REPOSITORY_NAME_PATTERN` |

## Esquema SQLite

`schema/openbot-workflow-engine-schema.sql` foi extraído do banco do OpenBot depois de aplicar todas as migrações
(`src/backend/openbot-database-schema.ts` + `src/backend/migrations/*`, até a versão mais recente): tabelas
`workflows`, `workflow_nodes`, `workflow_edges`, `workflow_versions`, `workflow_triggers`, `workflow_trigger_webhooks`,
`workflow_webhook_receipts`, `workflow_runs`, `workflow_steps`, `workflow_output_deliveries`, `workflow_github_*`,
`projection_messaging_connections`, `projection_webhook_route_revocations`.

## Resolução dos imports `@openbot/*`

O OpenBot resolve imports sem extensão (moduleResolution Bundler); o Althius usa NodeNext. Para não reescrever os
~1.850 imports do código clonado, os auxiliares ficam nos pacotes `packages/openbot-{contracts,i18n,logging,team-client}`,
que declaram o nome `@openbot/*` e exportam os próprios `src/`. O motor importa só por esses nomes; não há mais
cópias dos auxiliares dentro de `openbot-workflow-engine/src/`. O pacote é verificado com Bundler e publica `.d.ts` gerados em `types/`;
quem consome com NodeNext lê só os `.d.ts`. Em runtime o dev usa tsx e a produção usa esbuild, que resolvem sem extensão.
