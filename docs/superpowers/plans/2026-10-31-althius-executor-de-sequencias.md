# Executor de sequências até o ponto sem Unipile — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Fazer a sequência aprovada andar até a porta do envio: os passos vencem na data certa, uma resposta pausa e uma reunião encerra, a proposta pode ser editada, e existe a interface por onde o Unipile entra depois.

**Architecture:** Regras puras (dias úteis, vencimento) em `packages/contracts/src/sequences.ts`; o resultado vai no DTO (`nextStep`) e aparece no cartão. A resposta e a reunião entram em `createInteraction`, o ponto único por onde bots e pessoas registram contato. O despacho é uma função com um `SequenceSender` injetado e testada offline com um remetente falso; sem provedor configurado, nada é chamado.

**Spec:** `docs/superpowers/specs/2026-10-31-althius-crm-sinais-aprovacoes-sequencias-registro.md` e as decisões da memória (sequência inteira aprovada uma vez por humano; resposta pausa; Unipile por trás de um adaptador).

## Global Constraints

- Repositório público: dados falsos. Sem push. Commitar só caminhos explícitos.
- Sem migração nova (a tabela já tem `status`, `pauseReason`, `endedBy`, `sentAt`). Sem variável de ambiente nova.
- Todo texto visível com Lingui e pt-BR 0 faltando; cores por token; ícones lucide.
- Testes de Postgres só em arquivos novos, com o `.env` carregado à mão. Vitest com `--maxWorkers=1`.
- Não reiniciar a pilha de desenvolvimento; a API recarrega sozinha.

## Review Focus

- Uma resposta recebida pausa só a sequência ativa daquela conta, nunca a de outra conta nem a de outro espaço.
- Retomar depois de "respondeu" é decisão da pessoa; nada retoma sozinho.
- Editar uma sequência já aprovada é recusado; editar a de outro espaço é recusado.
- Um passo com atraso de 0 vence junto com a aprovação; fim de semana não conta como dia útil.
- O despacho nunca envia sem remetente, nunca envia duas vezes o mesmo passo e encerra a sequência no último passo.

---

### Task 1: Resposta pausa, reunião encerra

**Files:** `packages/db/src/accounts-interactions.ts` e testes (`target-accounts`/`account-tools` mocks; Postgres novo `accounts-interactions-sequences.postgres.test.ts`), `sequence-card.tsx` (rótulos).
- [ ] Testes que falham: `it("pauses the active sequence when an e-mail is received")`, `it("ends the active sequence when a meeting is recorded")`, `it("leaves other accounts' sequences alone")`, `it("does not touch a sequence for a sent message")`.
- [ ] Implementar em `createInteraction`: `email_received` → ativa vira pausada (`pauseReason: "replied"`); `meeting` → viva vira encerrada (`endedBy: "meeting"`). Só a da conta e do espaço da interação.
- [ ] Commit `Pause a sequence on a reply and end it on a meeting`.

### Task 2: Passos que vencem

**Files:** `packages/contracts/src/sequences.ts` (`addBusinessDays`, `nextStepOf`), `packages/db/src/sequences.ts` (`nextStep` no DTO), `sequence-card.tsx`.
**Interfaces:** `SequenceSchema.nextStep: { order: number; dueAt: string } | null`, só em sequência ativa; base é o envio do passo anterior, ou a aprovação para o primeiro.
- [ ] Testes que falham: `it("adds business days skipping the weekend")`, `it("makes the first step due at approval plus its wait")`, `it("bases the next step on the last one sent")`, `it("has no next step unless active")`; tela: `it("shows when the next step is due")`.
- [ ] Commit `Show when the next step is due`.

### Task 3: Editar a proposta

**Files:** contratos (`UpdateSequenceInput`), `rpc.ts` (`sequences.update`), `packages/db/src/sequences.ts` (`updateSequence`), rota, `sequence-card.tsx` (modo de edição) ou `sequence-editor.tsx`.
- [ ] Testes que falham: API `it("edits the name and steps of a proposed sequence")`, `it("refuses to edit one that is not proposed")`, `it("keeps the contact of a step that has one")`; tela `it("edits a step and saves")`, `it("removes a step but never the last")`.
- [ ] Substituir os passos de uma vez (numeração refeita); só em proposta, de conta viva.
- [ ] Commit `Edit a proposed sequence`.

### Task 4: Despacho e remetente

**Files:** `packages/adapters/src/sequence-dispatch.ts` e teste.
**Interfaces:** `SequenceSender { send(message: { channel; to: { name; email?; phone?; linkedinUrl? }; subject?; body }): Promise<void> }`; `dispatchDueSteps(deps: { prisma; sender?: SequenceSender; now: Date }): Promise<{ sent: number }>`.
- [ ] Testes que falham: `it("sends nothing without a sender")`, `it("sends the due step once and marks it sent")`, `it("ends the sequence after its last step")`, `it("skips a paused sequence and an archived account")`, `it("keeps the step pending when the sender fails")`.
- [ ] Commit `Dispatch due sequence steps through a sender`.

### Task 5: Textos, navegador e registro

- [ ] `intl:extract`, pt-BR, suítes dos pacotes tocados, navegador (resposta que pausa e proposta editada), registro `2026-10-31-althius-executor-de-sequencias-registro.md`, memória.
