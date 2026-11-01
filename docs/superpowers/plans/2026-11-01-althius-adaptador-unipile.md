# Adaptador Unipile (v2), parte do envio — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Copiar e adaptar do protótipo (`AppAlthius/supabase/functions/_shared/unipile/`) o cliente da Unipile v2, o contrato das chamadas, os leitores e a lógica de envio por canal, e ligá-los ao `SequenceSender`, tudo testado offline com `fetch` simulado.

**Architecture:** Camada de API em `packages/adapters/src/unipile/` (erros tipados, contrato zod, cliente HTTP, ponte com as operações, leitores). Em cima dela, `UnipileSequenceSender` implementa `SequenceSender` e decide por canal (e-mail, WhatsApp, LinkedIn). A conta Unipile de cada pessoa chega por um resolvedor injetado; a tabela e a tela de conexão ficam para a etapa seguinte.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-conectores-proposta.md` (Parte B) e o protótipo. Chave e URL entram por injeção, nunca por variável de ambiente nova nem por texto de chat.

## Global Constraints

- Só Unipile v2 (`https://api.unipile.com`, prefixo `/v2/{account_id}/…`, chave de serviço). Sem v1.
- Repositório público: dados falsos; nenhuma chave em arquivo. Sem push; commitar só caminhos explícitos.
- Sem rede nos testes: `fetch` injetado. Sem migração e sem variável de ambiente nesta etapa.
- Campos que o protótipo marcou "não confirmado" ficam marcados `unconfirmed:` e opcionais; a leitura nunca depende só deles.
- `vitest --maxWorkers=1`; sem reiniciar a pilha.

## Review Focus

- Falha incerta (5xx, 408, 429, rede, resposta ilegível) nunca reenvia: o passo não volta para pendente.
- Recusa definitiva (4xx) devolve o passo para pendente e nada saiu.
- A chave nunca aparece em erro, log nem mensagem; uma URL de outra origem é baixada sem a chave.
- LinkedIn: convite ao que não é conexão, mensagem a quem é; nota maior que o limite não é cortada em silêncio.
- WhatsApp: número inválido não chama a Unipile.

---

### Task 1: Núcleo HTTP

**Files:** `packages/adapters/src/unipile/{errors,common,contract,client}.ts` e testes.
**Interfaces:** `createUnipileClient({ baseUrl, apiKey, fetch?, timeoutMs? }): UnipileClient` com `request`, `json(path, opts, schema?)`, `bytes`; `UnipileRequestError`, `UnipileChatRequestError`, `UnipileUnreadableResponse`, `failureKind(error)`, `classifyProviderError(status, body)`; `v2` com os pedidos e respostas.
- [ ] Testes que falham: `it("sends the key in X-API-KEY and never leaks it in an error")`, `it("tells a definite refusal from an uncertain failure")`, `it("reads a response with its schema or says it is unreadable")`, `it("downloads another origin's file without the key")`, `it("classifies the provider's reason from the body")`.
- [ ] Commit `Add the Unipile v2 client`.

### Task 2: Ponte e leitores

**Files:** `packages/adapters/src/unipile/{readers,bridge}.ts` e testes.
**Interfaces:** `createUnipileBridge(client): UnipileBridge` com `sendEmail`, `startChat`, `sendChatMessage`, `sendInvitation`, `getLinkedInProfile`, `createAuthLink`, `disconnectAccount`, `listAccounts`.
- [ ] Testes que falham, com `fetch` simulado: rota e corpo de cada operação, `readLinkedInProfile` (conexão ou não), `readChatSent`, `disconnectAccount` tratando 404 como já removida, `listAccounts` com o estado.
- [ ] Commit `Add the Unipile bridge`.

### Task 3: O remetente de sequências

**Files:** `packages/adapters/src/unipile/sender.ts`, `sequence-dispatch.ts` (erro definitivo e passo de quem aprovou) e testes.
**Interfaces:** `createUnipileSequenceSender({ bridge, accounts: { accountFor(userId, channel): Promise<string | null> }, inviteNoteLimit? }): SequenceSender`; `SequenceSendRefused` (recusa definitiva, nada saiu); `SequenceMessage` ganha `senderUserId`; `dispatchDueSteps` devolve `{ sent, uncertain }`.
- [ ] Testes que falham: e-mail pela conta de quem aprovou; WhatsApp com `<dígitos>@s.whatsapp.net` e telefone inválido sem chamada; LinkedIn convite × mensagem pela distância de rede, nota longa recusada, InMail fora; sem conta remetente recusa definitiva; no despacho, recusa definitiva devolve o passo e falha incerta o mantém como enviado.
- [ ] Commit `Send sequence steps through Unipile`.

### Task 4: Registro e memória

- [ ] Registro `2026-11-01-althius-adaptador-unipile-registro.md` com o que falta (conexão das contas, webhook de respostas, job do worker, tela) e memória.
