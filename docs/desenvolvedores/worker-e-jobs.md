# Worker e jobs

`apps/worker` roda o que **não deve esperar uma requisição**. É um processo separado da API, e pode haver **vários** workers e várias instâncias da API ao mesmo tempo. Eles se coordenam **pelo Postgres**.

## Como funciona

- **Fila:** [Graphile Worker](https://worker.graphile.org) sobre o próprio Postgres (`WAKEUP_DRIVER=graphile`, o padrão). A API publica jobs por `JobPublisher`; o worker os consome por `JobWorkerHost`.
- **Sem fila global:** o trabalho que espera a rede **começa assim que chega**. Não existe contador global de vagas nem um laço de fila única no caminho quente. O que se limita é o **recurso específico** (um bot, um computador, o limite de um provedor), por **claims e leases** em tabelas do Postgres.
- **Idempotência:** jobs podem rodar de novo. Efeitos externos (e-mails, envios) passam por `ExternalEffect`, com chave de efeito, para não duplicar.

## O que roda

A raiz de composição está em `apps/worker/src/index.ts`. Além de processar os jobs, ela agenda **reconciliadores**, tarefas periódicas e idempotentes que deixam o sistema consistente:

| Reconciliador | O que faz |
| --- | --- |
| `reconcileSequences` | Envia os passos de sequência que venceram (`dispatchDueSteps`), pelas contas remetentes. |
| `reconcileDiscovery` | Executa as rodadas de busca de empresas salvas. |
| `reconcileCrm` | Atualiza o vínculo e as notas das contas com o CRM. |
| `reconcileCnpjBase` | Atualiza a base da Receita Federal quando sai um mês novo. |
| `reconcileModelCredits` | Concilia saldo e expiração dos créditos de modelos. |
| `reconcilePurchases` | Acompanha compras feitas por carteira de pagamento. |
| `reconcileCloudAgents` | Acompanha agentes de código na nuvem. |
| `reconcileComputerUpdates` | Atualiza computadores dos bots. |
| `reconcileIdleComputers` | **Dorme** os computadores parados. |
| `reconcileHomeStorage` | Limpa e confere o armazenamento das pastas dos bots. |
| `reconcileSecurityEventRetention` | Remove eventos de segurança antigos. |
| `reconcileDeadJobs` | Poda jobs mortos. |
| `reconcileRoutineRetryNotices` | Avisos de nova tentativa de rotinas. |

Cada reconciliador tem um intervalo próprio e pode ser executado por **qualquer** worker sem conflito: o que precisa de exclusividade usa lease no banco.

## Rotinas dos bots

Uma **rotina** (`Routine`) é uma instrução + um ou mais gatilhos (horário, mudança, webhook, mensagem, evento de ferramenta). O gatilho acorda o bot criando uma execução (`Run`). O horário usa expressões cron (`packages/core/src/cron.ts`) com o **fuso horário** do usuário. Veja [`routines.md`](../routines.md).

## Sequências

`packages/adapters/src/sequence-dispatch.ts` implementa o envio:

- `dispatchDueSteps` percorre os passos vencidos e devolve `{ sent, uncertain }`.
- O envio é feito por uma interface `SequenceSender` (hoje, o adaptador do Unipile v2, em `packages/adapters/src/unipile`).
- Uma recusa definitiva usa `SequenceSendRefused`; um resultado incerto **não** é reenviado automaticamente.
- Janelas de horário, limite diário e semanal, feriados e fuso são aplicados no cálculo do próximo horário (`sequence-times`).
- Uma **resposta** recebida pausa a sequência ativa da conta, e uma **reunião** a encerra (feito em `createInteraction`).

## Base de CNPJ

`cnpj-import.ts` lê os arquivos da Receita Federal **em fluxo**: baixa um ZIP e descompacta aos poucos, sem escrever os ZIPs no disco, e grava em lotes. Por isso o disco necessário é só o do banco. A primeira importação é **manual** (`pnpm --filter @althius/api cnpj:import`, com `--states` para limitar). `cnpj-updater.ts` só age depois que existe uma importação concluída: a cada 6 horas pergunta à Receita por um mês novo e, se houver, importa de novo para os mesmos estados e remove o que o mês não lista mais. Uma importação iniciada e não terminada nas últimas 12 horas é tratada como em andamento.

Para retomar uma importação interrompida: `cnpj:import -- --start-at Estabelecimentos9.zip`.

## Saúde

`apps/worker/src/health.ts` expõe a verificação de saúde. Em produção, o Compose reinicia o contêiner se ela falhar.

## Operação

- Escalar: aumente o número de réplicas do worker. Os leases evitam trabalho duplicado.
- Mexeu em jobs? Garanta que o handler seja **idempotente** e que erros transitórios lancem exceção (para a fila tentar de novo), enquanto erros definitivos sejam registrados e não repetidos.
- Se um job fica preso, `reconcileDeadJobs` poda os mortos, e `expire-stuck-run` encerra execuções travadas.
