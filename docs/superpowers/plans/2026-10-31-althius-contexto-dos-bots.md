# Althius: contexto e inteligência dos bots — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline). Os passos usam caixas `- [ ]`.

**Meta:** descobrir por que o bot responde algo que não tem a ver com o que acabou de ser perguntado e corrigir a causa medida, em vez de adivinhar.

**Arquitetura:** o runtime dos bots já calcula, a cada chamada ao modelo, uma "decisão de contexto" (`RuntimeContextDecision`: estratégia, cache previsto, tokens estimados, mensagens descartadas) e tem um gancho `onContextDecision`, que nem a API nem o worker ligam. Primeiro ligamos esse gancho a um log sem conteúdo. Depois reproduzimos o problema offline com uma conversa roteirizada e medimos o que sobrevive no contexto. A correção só entra depois da medição.

**Stack:** TypeScript, Vitest, `@althius/adapters` (runtime-context, history-compaction, pi-runtime), `@althius/logging`.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-inteligencia-contexto.md` (diagnóstico e hipóteses).

## Decisões que tomei e o Kauê pode corrigir

- **Medir antes de corrigir.** Há quatro hipóteses (corte do histórico por `retrieval`; janela assumida menor que a real; resumo de compactação que perde o fio; modelo que ignora o contexto) e nenhuma está provada. A Tarefa 3 só implementa a correção que a Tarefa 2 mostrar.
- **O log não leva conteúdo.** Só números e nomes: execução, estratégia, janela, mensagens do histórico, mensagens descartadas, tokens. Nunca texto de mensagem, instruções, chaves nem credenciais.
- **Nada de juiz por modelo de linguagem nesta fase.** A bateria offline mede se a informação **está** no contexto montado, que é verificável sem modelo. Julgar a qualidade das respostas fica opt-in e para depois, como o `AGENTS.md` manda.
- **A memória do negócio** (empresa, oferta, ICP, tom) **não entra aqui:** é do passo do ICP e do onboarding.
- **O estado de partida é zerado:** o histórico antigo se perdeu no incidente das chaves, então a conversa que falhava não pode ser relida. A reprodução será da conversa nova, que o Kauê refaz na Tarefa 4.

## Restrições globais

- Testes determinísticos e offline; sem chamar modelo real.
- O log passa por `@althius/logging` (`getLogger`), sem `console`.
- Sem variável de ambiente nova.
- Sem push. Um commit por tarefa. Nenhum teste `*.postgres.test.ts` amplo contra o banco do `.env` (ver a memória do projeto).

## Foco da revisão

- Nenhum campo do log contém texto de mensagem, instruções, argumentos de ferramenta ou credenciais, mesmo se a decisão ganhar campos no futuro (o log copia só a lista permitida). Tarefa 1.
- Histórico que cabe na janela não vira resumo sem necessidade; histórico que não cabe deixa um ponteiro para a fonte (`read_history`) em vez de sumir. Tarefa 2.
- Conversa muito longa continua dentro do orçamento (`ContextBudgetError` não aparece em casos que cabem). Tarefa 3.
- A compactação em lotes de 50 e os caminhos `cache-aware` e `snapshots` seguem passando nos testes existentes. Tarefa 3.

---

### Task 1: Tornar visível o que o modelo recebe

**Arquivos:**
- Criar: `packages/adapters/src/context-decision-log.ts` e `context-decision-log.test.ts`
- Modificar: `packages/adapters/src/runtime-context.ts` (a decisão ganha `contextWindow` e `historyMessages`), `packages/adapters/src/index.ts` (export), `apps/worker/src/index.ts` e `apps/api/src/app.ts` (passar `onContextDecision` ao `PiAgentRuntime`)

**Interfaces:**
- Consome: `RuntimeContextDecision`, `PiAgentRuntimeOptions["onContextDecision"]`.
- Produz: `RuntimeContextDecision` ganha `contextWindow: number | undefined` e `historyMessages: number` (quantas mensagens de histórico a execução tinha antes do corte); `logContextDecision(logger: { info(message: string, fields: Record<string, unknown>): void }): NonNullable<PiAgentRuntimeOptions["onContextDecision"]>`, que registra a mensagem `agent.context` com os campos `runId`, `strategy`, `predictedCache`, `estimatedInputTokens`, `droppedMessages`, `historyMessages`, `truncatedToolResults`, `contextWindow`, `inputTokens` e `outputTokens` (os do `usage`).

- [ ] **Passo 1: testes que falham** em `context-decision-log.test.ts`: `it("logs the selection numbers under agent.context")`; `it("never logs anything outside the allowed fields")` (a decisão de entrada leva campos extras `prompt`, `instructions` e `apiKey`, e nenhum aparece nos campos do log); `it("tolerates a missing usage")`. Em `runtime-context.test.ts`: `it("reports the window and the history size in the decision")`.
- [ ] **Passo 2:** `pnpm exec vitest run packages/adapters/src/context-decision-log.test.ts packages/adapters/src/runtime-context.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** `logContextDecision` copiando só a lista permitida; acrescentar os dois campos à decisão em `runtime-context.ts`; ligar nos dois lugares onde o `PiAgentRuntime` é criado.
- [ ] **Passo 4:** rodar os testes, os testes do `pi-runtime` e os `check` de `adapters`, `api` e `worker`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add packages apps && git commit -m "Log the context decision of every model call"`.

### Task 2: Reproduzir offline e medir o que sobrevive

**Arquivos:**
- Criar: `packages/adapters/src/context-recall.test.ts`

**Interfaces:**
- Consome: `createRuntimeContextPolicy(request).prepareContext(context, model)` como em `runtime-context.test.ts`; `DEFAULT_CONTEXT_STRATEGY`.
- Produz: nada que outros usem; é a bateria de medição.

- [ ] **Passo 1: escrever a bateria** (um `describe.each` por estratégia `retrieval`, `current` e `cache-aware`, por tamanho de conversa de 20, 60, 200 e 600 turnos de cerca de 300 tokens, e por janela de 32 mil, 128 mil e 272 mil tokens). Em cada caso o turno 3 afirma um fato ("o ICP do cliente é transportadoras do Brasil com mais de 200 funcionários") e o último pedido depende dele. A bateria afirma três invariantes: `it("keeps the original of every turn when the whole history fits")`; `it("leaves a source pointer for every turn that was summarized")` (o resumo carrega o id da mensagem para `read_history`); `it("keeps the fact reachable at every size")` (ou a mensagem original está no contexto, ou o ponteiro para ela está).
- [ ] **Passo 2:** `pnpm exec vitest run packages/adapters/src/context-recall.test.ts`. Esperado: **o resultado é o dado.** Falhas dizem em que estratégia, tamanho e janela o contexto perde o fio. Se tudo passar, a causa não está na montagem do contexto, e o ledger registra isso.
- [ ] **Passo 3:** ler e registrar no ledger a janela que o app assume para `openai-codex/gpt-5.6-luna` (catálogo do `pi-ai`) e comparar com a janela real do modelo. Se divergirem, é a hipótese 2.
- [ ] **Passo 4:** ledgerar a causa medida como `Ruling:` e decidir a Tarefa 3 pela tabela abaixo. Sem commit se nada mudou.

### Task 3: Corrigir a causa medida

**Arquivos:** os que a causa indicar, mais seus testes. A bateria da Tarefa 2 é o teste vermelho da correção.

**Interfaces:** nenhuma nova; a correção usa as existentes.

| O que a Tarefa 2 mostrou | Correção |
| --- | --- |
| Histórico que cabe vira resumo | `runtime-context.ts` mantém os originais enquanto a estimativa total couber no orçamento; o corte só entra quando não couber |
| A janela assumida é menor que a real | corrigir a janela na fonte (catálogo ou conexão), com teste do valor |
| O contexto está certo e o modelo ignora | acrescentar às instruções de execução, quando `read_history` e `search_history` estão ligadas, a regra "antes de responder algo que se refira ao que foi dito antes, busque no histórico", com teste de que a regra está presente só com as ferramentas ligadas |
| O resumo de compactação perde o fio | ajustar `history-compaction.ts` para o resumo carregar a última pergunta aberta, com teste |

- [ ] **Passo 1:** a bateria da Tarefa 2 (ou o teste novo da causa) falhando é o ponto de partida. Rodar e confirmar.
- [ ] **Passo 2: implementar** só a correção da linha que vale, o mínimo que passa.
- [ ] **Passo 3:** rodar a bateria, `pnpm exec vitest run packages/adapters/src/runtime-context packages/adapters/src/history-compaction packages/adapters/src/context-` e o `check` de `adapters`. Esperado: PASSA, sem regressão nos testes de cache e de checkpoint.
- [ ] **Passo 4: commit** `git add packages && git commit -m "Fix the context loss the recall battery measured"`.

### Task 4: Conferir com uma conversa de verdade

- [ ] **Passo 1:** subir o app local e pedir ao Kauê para refazer, com o bot dele, a conversa que falhava (uma pergunta, uma resposta, e uma pergunta de seguimento que dependa da anterior), e uma conversa longa com um fato no começo.
- [ ] **Passo 2:** ler as linhas `agent.context` do log do API ou do worker dessas execuções e mostrar a estratégia, a janela, o histórico, os descartes e os tokens.
- [ ] **Passo 3:** escrever `docs/superpowers/specs/2026-10-31-althius-contexto-registro.md` (causa medida, correção, o que não foi verificado) e atualizar a memória do projeto. Sem push.
