# Buscar o comitê de compra: plano de implementação

> Execução inline, uma tarefa por vez, com teste antes do código (executing-plans + TDD).

**Objetivo:** da seção "Comitê de compra" da conta, pedir a um bot que ache de 1 a 10 pessoas, com telefone, e-mail e LinkedIn, usando a inteligência Althius primeiro e os conectores do usuário para o que faltar.

**Spec:** `docs/superpowers/specs/2026-11-09-althius-comite-busca-design.md`

## Restrições globais

- Preço: `enrich.committee_member` = 10 créditos por pessoa achada (com e-mail **ou** telefone), cobrado adiantado por pessoa e estornado se não vier.
- Nada de "Treg" em texto visível. O fornecedor só aparece no adaptador.
- Cobrança e cartão de aprovação como o `discovery_round_run`: `committee_find` é gasto, então pede confirmação mesmo no modo "nunca perguntar" e não pode ser "sempre permitir".
- Não tocar em `vault/company.md` nem no que o Antigravity faz (grafo, onboarding, `packages/contracts/src/company-profile.ts`, `apps/web/src/pages/company-graph/**`). Personas do perfil entram depois.
- Texto da tela em inglês na fonte (Lingui), pt-BR preenchido no fim.

## Task 1: contratos

**Files:** `packages/contracts/src/platform-credits.ts`, `events.ts`, `builtin-tools.ts` (+ testes ao lado)

- Produz: `PLATFORM_ACTION_CREDITS["enrich.committee_member"] = 10`; `AskBlock.searchRun.people?: number` (inteiro ≥ 0, opcional); `"committee_find"` na lista de ferramentas nativas.
- Teste: o preço é inteiro positivo (o teste existente já cobre todos); `AskBlock` aceita `searchRun` com e sem `people`.

## Task 2: política de aprovação

**Files:** `packages/core/src/action-approval.ts` (+ teste)

- `committee_find` entra em `EXPLICIT_APPROVAL_BUILTIN_TOOLS` e `SPEND_CONFIRMATION_BUILTIN_TOOLS`.
- Teste: `toolConfirmsSpend("committee_find")` é verdadeiro; `planActionGate` pergunta no modo mais permissivo.

## Task 3: enriquecimento por pessoa

**Files:** `packages/adapters/src/enrichment.ts` (+ `enrichment.test.ts`)

- Produz:
  - `type EnrichedMember = { fullName: string; title?: string; linkedinUrl?: string; email?: string; phone?: string }`
  - `type CommitteeLookup = { domain?: string; company?: string; roles: string[]; limit: number }`
  - `type PhoneLookup = { linkedinUrl?: string; fullName?: string; domain?: string; email?: string }`
  - `EnrichmentProvider.people(lookup: CommitteeLookup, onCost?): Promise<EnrichedMember[]>` e `phone(lookup: PhoneLookup, onCost?): Promise<string | null>`.
- `RoutedEnrichment.people` chama `treg.people.search` (`company_domain` + `title`, ou `q` com o nome da empresa quando não há domínio), uma chamada por cargo até completar `limit`, sem repetir pessoa; `phone` chama `treg.people.phone.find`. Linhas e campos lidos de forma tolerante (`full_name|name`, `title|headline`, `linkedin_url`, `email`, `phone`).
- Testes (fetcher falso): manda domínio e cargo; cai para `q` sem domínio; junta cargos sem repetir; descarta linha sem nome; telefone achado e telefone nulo; o custo reportado soma.

## Task 4: a ferramenta `committee_find`

**Files:** `packages/adapters/src/committee-tools.ts` (novo, + teste), `builtin-tools.ts`, `run-tools-tasks.ts`, `pi-runtime-tools.ts`, `approval-ask.ts`, `packages/core/src/assistant-voice.ts`

- `findCommittee(input: { prisma: Pick<PrismaClient,"targetAccount"|"targetContact">; provider: EnrichmentProvider; credits: EnrichmentCredits; context: {spaceId; userId}; botId; runId; effectKey; args })`:
  1. valida `accountId` (conta do espaço, não arquivada) e `people` (1 a 10);
  2. acha as pessoas, tira as que já estão no comitê (LinkedIn, e-mail ou nome);
  3. para cada pessoa, cobra 10 créditos adiantado (`spend:${effectKey}:${i}`), completa e-mail e telefone, grava o custo, e **estorna** se não veio nem e-mail nem telefone; sem crédito, para e diz;
  4. devolve `{ people: [...], notFound: n }` sem gravar nada.
- Ferramenta registrada em `builtin-tools.ts` com `accountId`, `company`, `people`, `roles?`; o cartão é montado do lado do servidor: `searchRun: { name: company, credits: people × preço, maxCompanies: 0, people }`.
- Testes: acha tudo (cobra N×10); acha parte (estorna o resto); não acha nada (nada cobrado); sem crédito no meio; mesma chamada repetida não cobra duas vezes (mesma chave); pessoa já no comitê é ignorada; conta de outro espaço é recusada; serviço fora do ar vira erro sem cobrança.

## Task 5: cartão no chat

**Files:** `apps/web/src/components/AskCard.tsx` (+ teste)

- Com `searchRun.people`: título "Find the buying committee of “X”?", linhas "Costs up to N credits, given back for anyone not found." e "Brings up to P people."; botões "Search" e "Cancel".
- Teste: renderiza as duas formas (empresas e pessoas).

## Task 6: a tela

**Files:** `apps/web/src/pages/accounts/committee-search.tsx` (novo, + teste), `lgpd-dialog.tsx` (título opcional), `apps/web/src/lib/accounts/use-committee-search.ts` (novo), `account-page.tsx`

- `CommitteeSearch({ account, contacts, bots, connectors, lgpd, onAsk })`: fontes (Althius + conectores), pessoas (1–10), bot (se mais de um), botão. Sem fonte marcada, o botão fica desligado. Sem aceite LGPD lembrado, abre o diálogo antes de enviar. O texto do pedido põe as fontes na ordem (Althius primeiro), traz os dados da conta e as pessoas que já estão no comitê.
- `useCommitteeSearch(accountId)`: bots, conectores (`connections.list`: Apollo, Hunter, Clay, Lusha, Apify; os que não estão `connected` ficam desligados), `useLgpd("committee_enrichment")` e `ask`.
- `account-page.tsx`: renderiza `CommitteeSearch` acima de `AccountCommittee`, mesmo `onAsk` de Enviar ao CRM (abre o chat do bot).
- Testes: pedido com Althius primeiro e conectores depois; conector não conectado fica desligado; sem fonte o botão desliga; LGPD pedido uma vez; pedido inclui os contatos existentes; custo "até N créditos" muda com as pessoas.

## Task 7: fechamento

- Lingui: extrair, preencher pt-BR **dos meus textos**, compilar, commitar os 12 `.po`.
- Tipos (contracts, core, adapters, web, api, worker), Biome nos arquivos, testes das áreas. Commit só dos caminhos explícitos.
