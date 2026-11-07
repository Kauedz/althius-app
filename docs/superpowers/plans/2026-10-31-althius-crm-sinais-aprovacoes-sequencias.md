# Enviar ao CRM, Buscar sinais, Sequências, Aprovações e Sinais Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Fechar o que a página da conta deixou de fora e abrir os módulos Sequências, Aprovações e Sinais, copiando e adaptando o protótipo (`AppAlthius/projeto-althius-frontend/src`).

**Architecture:** O Althius não tem a camada "fonte" do protótipo: a tela fala com `rpc.*` e os bots agem por ferramentas. Então cada peça do protótipo vira (a) uma rota oRPC com serviço em `packages/db`, (b) uma ferramenta do bot quando o protótipo pedia aos Agentes, (c) a tela copiada e ligada ao `rpc`. Onde o protótipo pede créditos, Unipile ou Monitoramentos pagos, entra o ponto de parada descrito em cada tarefa.

**Spec:** `docs/superpowers/specs/2026-10-31-althius-pagina-da-conta-registro.md` e as decisões da memória do projeto (Unipile por trás de um adaptador; sequência inteira aprovada uma vez por humano; resposta pausa).

## Global Constraints

- Repositório público: dados falsos. Sem push. Commitar só caminhos explícitos (o Antigravity edita a mesma pasta).
- Migrações só aditivas; modelos novos entram em `ROW_SECURITY_MODELS` com políticas `_system` e `_tenant`.
- Todo texto visível com Lingui e pt-BR 0 faltando. Cores só por token, ícones lucide.
- Sem variável de ambiente nova. Provedores atrás de interface neutra e testes offline.
- Testes de Postgres só em arquivos novos, com o `.env` carregado à mão; nunca suítes inteiras.
- Pouca memória na máquina: rodar vitest com `--maxWorkers=2`; não reiniciar a pilha de desenvolvimento à toa.

## Review Focus

- Enviar ao CRM duas vezes: a segunda não duplica e não sai de "No CRM".
- Sequência ativa de conta arquivada: pausa e não envia.
- Aprovar uma sequência de outro espaço: recusado.
- Um bot não pode aprovar a própria sequência.
- Resposta de contato pausa a sequência (regra gravada, execução quando houver remetente).

---

### Task 1: Enviar ao CRM (servidor)

**Files:** schema + migração `target_account_crm` (`crmName`, `crmUrl`, `sentToCrmAt` anuláveis em `target_accounts`), `packages/db/src/accounts.ts`, contratos (`AccountDetail`, `MarkInCrmInput`), `rpc.ts` (`accounts.markInCrm`), rota, ferramenta `account_mark_in_crm` (contratos, adaptadores, `run-tools-tasks`).
**Interfaces:** Produz `markAccountInCrm(prisma, spaceId, {id, crmName, crmUrl?})` que põe o estágio em `in_crm` e grava a data uma vez (repetir não troca a data nem o estágio); `AccountDetail.crmName|crmUrl|sentToCrmAt`.
- [ ] Testes que falham: banco/API `it("marks an account as in the CRM once")`, `it("refuses another space's account")`; ferramenta `it("marks the account and keeps the first date")`.
- [ ] Implementar; migração aplicada ao banco de desenvolvimento só depois de conferir o alvo.
- [ ] Commit `Mark an account as sent to the CRM`.

### Task 2: Enviar ao CRM e Buscar sinais de novo (tela)

**Files:** `apps/web/src/pages/accounts/account-actions.tsx` e teste, `account-crm-request.ts` (texto do pedido ao bot), `use-accounts.ts` (`markInCrm`), `account-page.tsx`.
**Interfaces:** `AccountActions({ account, contacts, signals })`: botão Enviar ao CRM abre a confirmação (o que vai; escolher o bot quando há mais de um; "Pedir ao bot", "Marcar como no CRM" com nome e link); conta já enviada mostra "Enviada ao {CRM}" com o link. Buscar sinais de novo manda ao bot o pedido de pesquisar sinais novos da conta e registrá-los com `signal_add`. O pedido sai por `rpc.threads.send` e a tela leva à conversa do bot.
- [ ] Testes que falham: `it("asks the chosen bot with the account, contacts and signals")`, `it("marks the account by hand")`, `it("shows where an account was sent")`, `it("asks the bot to search for new signals")`.
- [ ] Implementar copiando `EnviarAoCrm` e `BuscarSinaisDeNovo` sem créditos nem Conexões do protótipo.
- [ ] Commit `Send accounts to the CRM and search for new signals`.

### Task 3: Sequências (servidor)

**Files:** schema + migração (`target_sequences`, `target_sequence_steps`), serviço `packages/db/src/sequences.ts`, contratos `sequences.ts`, `rpc.ts` (`sequences.list|get|create|update|approve|pause|resume|end`), rotas, ferramentas `sequence_propose` e `sequence_list`.
**Interfaces:** `Sequence { id, accountId, name, status: "draft"|"proposed"|"active"|"paused"|"ended", pauseReason?, endedBy?, steps[], participantIds[], createdByName }`; `Step { order, channel: "email"|"linkedin"|"whatsapp", delayDays, subject?, body }`; `SequenceSender` (interface neutra, sem provedor: o passo vence e fica "waiting for a sender").
- [ ] Testes que falham: transições de estado, aprovação por humano e não pelo bot, conta arquivada pausa, outro espaço isolado.
- [ ] Commit `Add sequences to accounts`.

### Task 4: Sequências (telas)

**Files:** `apps/web/src/pages/sequences/*` (lista, detalhe com steps, aprovar, pausar, encerrar), seção "Sequência" na página da conta, `module-page.tsx`.
- [ ] Testes de tela por comportamento; copiar de `sequencias.tsx` e `detalhe-sequencia.tsx` só o que a Task 3 sustenta.
- [ ] Commit `Show sequences`.

### Task 5: Aprovações

**Files:** `apps/web/src/pages/approvals/*`, `rpc.sequences.list` filtrado por `proposed`.
- [ ] Fila das sequências propostas com Aprovar e Recusar; aprovação de ação das ferramentas continua nas conversas e em Configurações.
- [ ] Commit `Add the approvals queue`.

### Task 6: Sinais

**Files:** `apps/web/src/pages/signals/*` sobre `packages/core/src/signal-catalog`.
- [ ] Catálogo de modelos que criam rotinas agendadas do bot; "Meus sinais" lista essas rotinas; "Descrever um sinal" abre a conversa com o bot.
- [ ] Commit `Add signals`.

### Task 7: Catálogos, verificação e registro

- [ ] `intl:extract`, pt-BR, suítes dos pacotes tocados, navegador (com a pilha só se houver memória), registro em `docs/superpowers/specs/2026-10-31-althius-crm-sinais-aprovacoes-sequencias-registro.md`, memória.
