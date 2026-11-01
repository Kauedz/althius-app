# Contas remetentes (Unipile) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Cada pessoa liga a própria conta de e-mail, WhatsApp e LinkedIn pela Unipile; o app guarda qual conta é de quem, acompanha o estado dela por webhook e entrega ao remetente de sequências a conta certa.

**Architecture:** Tabela `sender_accounts` com a tentativa (`attemptId`, o `state` do link hospedado). `UnipileSettings` guarda a chave e o segredo do webhook cifrados no mesmo cofre das integrações (tabela `integration_provider_configs`, id `unipile`). O webhook v2 (assinatura `unipile-signature`) conclui a conexão e atualiza o estado; a conta que cai pausa as sequências que dependiam dela. A tela fica na página de Sequências.

**Spec:** `docs/superpowers/specs/2026-11-01-althius-adaptador-unipile-registro.md` e o protótipo (`unipile-account-status/handler.ts`, `_shared/unipile/events.ts`).

## Global Constraints

- Só Unipile v2. A chave e o segredo nunca vão para env var nova, log, erro ou chat; só pelo cofre, e só o dono da implantação os grava.
- Repositório público: dados falsos. Sem push. Commitar só caminhos explícitos. Sem rede nos testes.
- Migração só aditiva, com segurança por linha. Textos com Lingui e pt-BR 0 faltando.
- `vitest --maxWorkers=1`; testes de Postgres só em arquivo novo com o `.env` carregado à mão.

## Review Focus

- Um webhook sem assinatura válida, ou com assinatura velha (mais de 5 minutos), é recusado antes de ler o evento.
- A conexão só é concluída para uma tentativa que existe e ainda espera; a conta de uma pessoa nunca vira de outra.
- Conta que cai (credenciais, erro, removida) pausa só as sequências ativas dessa pessoa que ainda têm passo pendente naquele canal.
- Desconectar remove a conta na Unipile (404 vale como já removida) e do banco, e pausa o que dependia dela.
- Quem não é o dono da implantação não grava a chave.

---

### Task 1: Contas remetentes no banco

**Files:** schema + migração `sender_accounts` (+ lista de segurança por linha), `packages/db/src/sender-accounts.ts` e testes (unidade com mock; Postgres em arquivo novo).
**Interfaces:** `startSenderAttempt(prisma, spaceId, userId, channel, reconnect?)`, `completeSenderAttempt(prisma, {attemptId, unipileAccountId})`, `applySenderStatus(prisma, unipileAccountId, "connected" | "attention")`, `senderAccountFor(prisma, spaceId, userId, channel)`, `listSenderAccounts(prisma, spaceId, userId)`, `removeSenderAccount(prisma, spaceId, userId, channel)`; `pauseSequencesNeeding(prisma, spaceId, userId, channel)`.
- [ ] Testes que falham: nova tentativa apaga a pendente antiga; concluir só vale para tentativa pendente e existente; trocar de conta substitui a anterior; estado que cai pausa só o que dependia; `senderAccountFor` só devolve conta conectada.
- [ ] Commit `Keep each person's sender accounts`.

### Task 2: Chave da Unipile, assinatura e eventos

**Files:** `packages/adapters/src/unipile/{settings,webhook}.ts` e testes; ajuste do remetente e do despacho (`spaceId` na mensagem).
**Interfaces:** `UnipileSettings { configured(); save({apiKey, webhookSecret}, context); resolve(): Promise<{ bridge; webhookSecret } | undefined> }`; `verifyUnipileSignature(rawBody, header, secret, now?)`; `parseUnipileEvent(raw): UnipileEvent` (conexão, estado de conta, ignorado); `handleUnipileWebhook({ rawBody, signature, secret, db, now })`.
- [ ] Testes que falham: assinatura certa, errada, ausente e velha; eventos `account.add`, `account.reconnect`, estados e desconhecido; o handler conclui a conexão ou aplica o estado e responde.
- [ ] Commit `Read Unipile webhooks`.

### Task 3: API

**Files:** contratos e `rpc.ts` (`senderAccounts.list|connect|refresh|disconnect`, `unipileSetup.get|save`), rotas, rota HTTP `POST /api/webhooks/unipile`, composição em `app.ts`/`router.ts`.
- [ ] Testes que falham: conectar devolve o link e cria a tentativa; sem chave configurada recusa; listar traz só as contas de quem pede; desconectar chama a Unipile e o banco; a rota do webhook responde 401 sem assinatura e 200 com; só o dono grava a chave; refresh só conclui quando há uma conta nova e sem ambiguidade.
- [ ] Commit `Connect sender accounts through Unipile`.

### Task 4: Tela

**Files:** `apps/web/src/pages/sequences/sender-accounts.tsx` e teste, hook, `sequences-page.tsx`.
- [ ] Testes que falham: mostra e-mail, WhatsApp e LinkedIn com o estado; Conectar abre o link; Reconectar quando precisa de atenção; Desconectar; o dono vê o formulário da chave quando falta, os demais veem aviso curto.
- [ ] Commit `Show sender accounts on the sequences page`.

### Task 5: Registro e memória

- [ ] Registro, memória e o que falta (job do worker, resposta de WhatsApp e LinkedIn, conta Unipile).
