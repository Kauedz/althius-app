# Althius, fase 4: Contas e Kanban com dados reais — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline). Os passos usam caixas `- [ ]`. Este plano **substitui** a versão com dados de demonstração (commit `3e4ab945`).

**Meta:** contas, contatos e sinais reais por workspace, gravados no banco, que os **bots criam por ferramentas** e as **pessoas criam à mão**, e que a tela mostra: abas Contas e Contatos; em Contas, tabela e Kanban dos oito estágios, com selo de sinais, aderência e a pilha de avatares do comitê.

**Arquitetura:** segue o molde do quadro de tickets do Althius, peça por peça: tabelas por workspace com segurança por linha (`Board`/`Ticket` em `packages/db`), contratos Zod e rotas oRPC (`packages/contracts/src/board.ts`, `apps/api/src/routes/boards.ts`), ferramentas dos bots (`packages/adapters/src/ticket-tools.ts`), aviso ao vivo (`board-live.ts`) e a tela (`pages/Board.tsx`). Bot e pessoa gravam nos mesmos registros pela mesma lógica; o Kanban atualiza sozinho.

**Stack:** Prisma 7 e Postgres 16, oRPC, Zod, React 19 com TanStack Query, shadcn sobre Base UI (`Tabs`, `Table`, `Dialog`, `Field`, `Input`, `NativeSelect` já em `@althius/ui-web`), lucide, Lingui, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 6, item 1; `…-visao-geral-design.md`, seção 4 (fluxo do produto). Protótipo em `AppAlthius/projeto-althius-frontend` (`paginas/contas.tsx`, `kanban-de-contas.tsx`).

## Decisões que tomei e o Kauê pode corrigir

- **Sem a aba Descobertas.** No protótipo ela depende do motor de busca e de créditos (projeto 2); com dados reais ela ficaria vazia ou falsa. O que o bot achar entra como conta no estágio **Descoberta** do Kanban, que faz o mesmo papel.
- **Sinais mínimos:** cada sinal é uma frase com data e fonte, que o bot ou a pessoa anexa à conta. "Quente" = sinal de menos de 30 dias, a regra do protótipo. O catálogo de 58 tipos, os monitoramentos e os coletores são a fase 6.
- **Ferramentas dos bots:** `account_list`, `account_create`, `account_update`, `contact_list`, `contact_add` e `signal_add`. `contact_list` devolve os contatos de uma conta com e-mail, telefone e LinkedIn, e existe para o bot conseguir levar uma conta e o comitê a outro sistema (por exemplo o HubSpot, pelo conector); o botão "Enviar ao CRM" continua sendo do projeto 2. Criar conta com um domínio que já existe no workspace **devolve a conta existente**, sem duplicar (o bot pode repetir a pesquisa sem sujar o quadro); o mesmo vale para contato com o mesmo e-mail na conta.
- **Domínio normalizado:** `https://www.Acme.com/pt` e `acme.com` são a mesma conta.
- **"No CRM" não é atribuível** nem pela tela nem pelo bot: só o envio ao CRM (projeto 2) levará uma conta até lá.
- **Qualquer membro do workspace lê e escreve** (como nos tickets). Sem apagar conta ou contato nesta fase: o estágio **Descartada** cumpre esse papel.
- **Sem variável de ambiente nem flag nova.** O quadro de tickets só liga com `ticketBoardEnabled`; contas ficam sempre ligadas.
- **A tela só edita o que é visível no Kanban:** criar conta, criar contato, mover de estágio e marcar aderência. Editar os demais campos vem com a página da conta (fase 5).
- **O nome da conta ainda não abre a página da conta** (fase 5). Sem link morto.
- **Workspace sem contas** mostra uma linha curta e o botão "New account"; o caminho de preenchê-lo é pedir a um bot ou cadastrar à mão.

## Textos novos e por que existem (AGENTS.md)

Abas: Accounts, Contacts. Vista: Table, Kanban. Colunas: Company, Stage, Signals, Fit, Committee, Last signal; Name, Role, Company, Channels. Estágios: Discovery, Hot, Fit, Reaching out, Replied, Meeting, In CRM, Discarded. Aderência: Fit, Not a fit. Controles: Search accounts, Move to. Cadastro: New account, New contact, Name, Website, Segment, Role, Email, Phone, LinkedIn, Account, Create, Cancel. Vazios e erros, só quando a lista acaba ou algo falha: No accounts yet, No contacts yet, No accounts match (com Clear search), Couldn't save. Try again. Todo texto é rótulo de dado ou de controle; não há frase explicando a tela. O selo de sinais mostra só o número; o nome acessível ("Hot, 3 signals") não aparece.

## Restrições globais

- **Migração só adiciona** (tabelas e índices): o `AGENTS.md` exige que continue valendo para a versão anterior durante o deploy. Segurança por linha na geração de políticas atual, como as migrações recentes (`20261030130000_trusted_link_sites` é o exemplo).
- Segurança sensível: toda leitura e escrita passa pelo `spaceId` do ator (API) ou da execução (ferramenta); nada recebe `spaceId` do cliente.
- Contratos em `packages/contracts`, lógica de banco em `packages/db`, ferramentas em `packages/adapters`; a tela só expressa intenção e mostra estado.
- Cores só por tokens (`primary` para o quente, `muted-foreground` para o secundário); componentes de `@althius/ui-web`; ícones lucide; `import type` no topo; nada de hex.
- Todo texto visível por Lingui (fonte em inglês, pt-BR traduzido, 0 faltando); nomes acessíveis curtos.
- Testes determinísticos e sem rede; testes de Postgres só onde o molde já os tem (`*.postgres.test.ts`). Sem push. Um commit por tarefa.

## Foco da revisão

- **Isolamento:** um membro do workspace A não lê nem altera contas do B pela API, pela ferramenta nem pelo fluxo ao vivo. Tarefas 2, 3 e 4.
- **Corrida:** dois bots criando o mesmo domínio ao mesmo tempo terminam com uma só conta (restrição única, sem erro para o segundo). Tarefas 2 e 4.
- **Variantes de domínio** (`https://www.Acme.com/pt`, `ACME.com`) viram uma só; texto sem ponto ("acme") é recusado com mensagem clara. Tarefa 2.
- **`in_crm` recusado** na rota, na ferramenta e no menu do cartão; soltar o cartão na própria coluna não faz nada. Tarefas 3, 4 e 7.
- **O bot grava e o Kanban aberto muda sem recarregar.** Tarefas 3 e 5.
- **Sinal com 29 dias e 23 horas conta como quente; com 30 dias exatos, não.** Conta sem sinal, sem aderência avaliada ou sem contatos mostra "—" e nenhum selo. Tarefas 1 e 6.
- **Busca** sem acento nem maiúsculas ("logistica" acha "Logística"). Tarefa 5.
- **Workspace vazio:** o estado vazio aparece, "New account" cria e a conta surge sem recarregar. Tarefa 8.
- **Lista grande:** a API devolve no máximo 500 contas (mais recentes primeiro) e a ferramenta pagina de 50 em 50. Tarefas 3 e 4.
- **Largura de celular:** a tabela e o Kanban rolam na horizontal, a página não. Conferência no navegador, Tarefa 9.

---

### Task 1: Contratos

**Arquivos:**
- Criar: `packages/contracts/src/accounts.ts` e `accounts.test.ts`
- Modificar: `packages/contracts/src/rpc.ts` (blocos `accounts` e `contacts`, logo depois de `tickets`), `packages/contracts/src/index.ts` (export)

**Interfaces:**
- Produz: `ACCOUNT_STAGES = ["discovery","hot","fit","reaching_out","replied","meeting","in_crm","discarded"] as const`; `AccountStageSchema`; `ASSIGNABLE_ACCOUNT_STAGES` (todos menos `in_crm`); `FitSchema = z.enum(["fit","not_fit"])`; `SIGNAL_VALIDITY_DAYS = 30`; `isSignalValid(firedAt: string, now: Date): boolean` (válido de `firedAt` até antes de completar 30 dias; data futura não vale); `normalizeDomain(input: string): string | null` (minúsculas, sem esquema, caminho, porta nem `www.`; `null` se não houver ponto); `AccountSchema { id; spaceId; name; domain: string|null; segment: string|null; fit: Fit|null; stage; hotSignals: number; lastSignal: { phrase; firedAt; source: string|null }|null; contactCount: number; committee: string[] /* até 3 nomes */; createdByBotId; createdByUserId; createdAt; updatedAt }`; `ContactSchema { id; accountId; accountName; name; role|null; email|null; phone|null; linkedinUrl|null; createdAt }`; entradas `CreateAccountInput { name (1–200); domain?; segment? (≤80); fit?; stage? (assignable, padrão discovery) }`, `UpdateAccountInput { id; name?; segment?: string|null; fit?: Fit|null }`, `MoveAccountInput { id; stage: assignable }`, `ListAccountsInput { q?; stage? }`, `CreateContactInput { accountId; name; role?; email?; phone?; linkedinUrl? }`, `AddSignalInput { accountId; phrase (1–300); source?; firedAt? }`, `ListContactsInput { accountId? }`, `AccountEventSchema { spaceId; createdAt }`; no `rpc`: `accounts: { list, create, update, move, subscribe }`, `contacts: { list, create }`.

- [ ] **Passo 1: testes que falham**: `it("normalizes domains")` (`https://www.Acme.com/pt` → `acme.com`; `acme.com:8080` → `acme.com`; `acme` → `null`; espaços); `it("counts a signal as valid until its 30th day")` (29 d 23 h → true; 30 d exatos → false; futuro → false); `it("refuses In CRM as an assignable stage")`; `it("keeps the optional fields optional")`; `it("trims and bounds the name")`.
- [ ] **Passo 2:** `pnpm exec vitest run packages/contracts/src/accounts.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** `accounts.ts` e ligar no `rpc.ts` e no `index.ts`.
- [ ] **Passo 4:** rodar o teste e `pnpm --filter @althius/contracts check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add packages/contracts && git commit -m "Add the accounts contracts"`.

### Task 2: Banco

**Arquivos:**
- Modificar: `packages/db/prisma/schema.prisma` (modelos e relações em `Space`, `Bot` e `User`), `packages/db/src/row-security.ts` (lista `ROW_SECURITY_MODELS`), `packages/db/src/index.ts`
- Criar: `packages/db/prisma/migrations/<data>_accounts/migration.sql`, `packages/db/src/accounts.ts`, `packages/db/src/accounts-live.ts`, `packages/db/src/accounts.postgres.test.ts`, `packages/db/src/accounts-live.test.ts`

**Interfaces:**
- Consome: `normalizeDomain`, `isSignalValid`, `AccountSchema` etc. da Tarefa 1.
- Produz (tabelas): `accounts` (`id`, `spaceId`, `name`, `domain?`, `segment?`, `fit?`, `stage` padrão `discovery`, `createdByBotId?`, `createdByUserId?`, datas; **único `(spaceId, domain)`**; índice `(spaceId, stage)`), `contacts` (`id`, `spaceId`, `accountId` com cascata, `name`, `role?`, `email?`, `phone?`, `linkedinUrl?`, `createdByBotId?`, `createdByUserId?`, datas; índice `(accountId)`; único `(accountId, email)`), `account_signals` (`id`, `spaceId`, `accountId` com cascata, `phrase`, `source?`, `firedAt`, `createdByBotId?`, `createdByUserId?`; índice `(accountId, firedAt)`).
- Produz (código): `toAccountDto(row: AccountRow & { contacts: Pick<ContactRow,"name">[]; signals: SignalRow[] }, now: Date): Account`; `toContactDto(row: ContactRow & { account: { name: string } }): Contact`; `listAccountRows(prisma, spaceId, filter: { q?: string; stage?: AccountStageValue }, take: number)` (mais recentes primeiro, com contatos e sinais); `upsertAccountByDomain(tx, spaceId, data)` que devolve a conta existente quando o domínio já existe e trata a corrida pela restrição única; `createAccountEvents(realtime?: RealtimeFanout): AccountEvents` com `notify(spaceId)` e `follow(spaceId, signal?)`, no tópico `accounts:<spaceId>`, no mesmo desenho de `board-live.ts`.

- [ ] **Passo 1: testes que falham**: em `accounts.postgres.test.ts` (no molde de `board.postgres.test.ts`): `it("hides a space's accounts from another space")` (contas, contatos e sinais, lendo como tenant B); `it("refuses to write without a tenant context")`; `it("keeps one account per domain in a space and allows the same domain in another space")`; `it("returns the existing account on a concurrent create of the same domain")` (duas criações em paralelo, uma linha); `it("lets accounts without a domain coexist")`; `it("cascades contacts and signals when the account goes")`; `it("derives hot signals and the last signal from the dates")`. Em `accounts-live.test.ts`: `it("delivers a notify to a follower of the same space only")`.
- [ ] **Passo 2:** `pnpm --filter @althius/db generate` e `pnpm exec vitest run packages/db/src/accounts`. Esperado: FALHA (modelos inexistentes).
- [ ] **Passo 3: implementar** o schema, a migração (`CREATE TABLE`, índices, chaves estrangeiras, `ENABLE ROW LEVEL SECURITY` com as três políticas `_system`, `_previous_release` e `_tenant` para as três tabelas, copiando a forma de `20261030130000_trusted_link_sites`), o registro em `ROW_SECURITY_MODELS`, `accounts.ts` e `accounts-live.ts`. Aplicar com `pnpm --filter @althius/db migrate` no Postgres local.
- [ ] **Passo 4:** rodar os testes de `packages/db` (inclusive `row-security.postgres.test.ts`) e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add packages/db && git commit -m "Add accounts, contacts and signals with row security"`.

### Task 3: API

**Arquivos:**
- Criar: `apps/api/src/routes/accounts.ts`, `apps/api/src/accounts.test.ts`, `apps/api/src/accounts-app.postgres.test.ts`
- Modificar: `apps/api/src/router.ts` (`...accountsRoutes(ctx)`), `apps/api/src/routes/context.ts` e `apps/api/src/app.ts` (criar `accountEvents` com o `realtime`, como `boardEvents`)

**Interfaces:**
- Consome: contratos da Tarefa 1; `listAccountRows`, `upsertAccountByDomain`, `toAccountDto`, `toContactDto`, `createAccountEvents` da Tarefa 2.
- Produz: `accountsRoutes(ctx: RouterContext)` com `accounts.list` (até 500, mais recentes primeiro; `q` em nome e domínio sem curinga solto, via `escapeSearchWildcards`), `accounts.create`, `accounts.update`, `accounts.move`, `accounts.subscribe` (com batimento e releitura de sessão como em `boards.subscribe`), `contacts.list`, `contacts.create`. Todas tiram o `spaceId` de `context.actor`; cada escrita chama `accountEvents.notify`.

- [ ] **Passo 1: testes que falham** em `accounts.test.ts`: `it("lists the actor's space only")`; `it("creates an account with a normalized domain")`; `it("returns the existing account for a repeated domain")`; `it("refuses a domain without a dot")`; `it("moves an account between stages")`; `it("refuses to move an account into In CRM")`; `it("refuses to move an account of another space")`; `it("creates a contact only on an account of the space")`; `it("returns the existing contact for a repeated email")`; `it("notifies the space's followers after a write")`; `it("caps the list at 500")`. No `accounts-app.postgres.test.ts`: `it("keeps two spaces apart through the router")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/api/src/accounts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** as rotas e a ligação no contexto.
- [ ] **Passo 4:** rodar os testes de `apps/api/src` que tocam o roteador (`router.test.ts`, `board*.test.ts`) e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/api && git commit -m "Add the accounts API"`.

### Task 4: Ferramentas dos bots

**Arquivos:**
- Criar: `packages/adapters/src/account-tools.ts` e `account-tools.test.ts`
- Modificar: **todo lugar onde `ticket_create` aparece** (a busca `grep -rn "ticket_create" packages apps --include=*.ts` lista: `packages/contracts/src/builtin-tools.ts`, `packages/adapters/src/builtin-tools.ts`, `run-tools-tasks.ts`, `run-tool-selection.ts`, testes de esquema e de índice), `packages/core/src/action-approval.ts` se ele classificar ferramentas por nome, e a criação do `ticketChanges`/`accountEvents` em `apps/api/src/app.ts` e no worker, para a ferramenta avisar a tela

**Interfaces:**
- Consome: contratos e `packages/db` das Tarefas 1 e 2.
- Produz: `listAccounts(deps, { spaceId, q?, stage?, cursor? })` (50 por página, `nextCursor`), `createAccount(deps, { spaceId, botId?, userId, name, domain?, segment?, fit?, stage? })`, `updateAccount(deps, { spaceId, id, name?, segment?, fit?, stage? })` (`stage` só os atribuíveis), `listContacts(deps, { spaceId, accountId, cursor? })` (50 por página, `nextCursor`; conta de outro workspace devolve erro), `addContact(deps, { spaceId, botId?, userId, accountId, name, role?, email?, phone?, linkedinUrl? })`, `addSignal(deps, { spaceId, botId?, userId, accountId, phrase, source?, firedAt? })`, todas devolvendo `{ error: string }` quando a entrada é inválida (mesmo formato de `ticket-tools.ts`); ferramentas expostas ao bot: `account_list` e `contact_list` (só leitura), `account_create`, `account_update`, `contact_add`, `signal_add`, com descrições curtas que dizem que repetir um domínio devolve a conta existente.

- [ ] **Passo 1: testes que falham** em `account-tools.test.ts`: `it("creates an account in Discovery by default")`; `it("returns the existing account for a repeated domain instead of duplicating")`; `it("refuses In CRM")`; `it("refuses an account id from another space")`; `it("adds a contact and returns the existing one for the same email")`; `it("adds a signal dated now by default and keeps a given date")`; `it("pages the list from 50 on")`; `it("lists an account's contacts with email, phone and LinkedIn")`; `it("refuses to list the contacts of another space's account")`; `it("reports invalid input as an error text, not a throw")`; `it("notifies the space after a write")`. Nos testes de registro já existentes: as seis ferramentas aparecem nos esquemas do bot e `account_list` e `contact_list` contam como só leitura.
- [ ] **Passo 2:** `pnpm exec vitest run packages/adapters/src/account-tools.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** `account-tools.ts` e registrar as seis ferramentas em cada lugar que a busca por `ticket_create` mostrou, seguindo o que o quadro de tickets faz.
- [ ] **Passo 4:** `pnpm exec vitest run packages/adapters packages/contracts packages/core` e os `check`. Esperado: PASSA; o que falhar por carga ou por Windows já conhecido vai para o registro com o nome.
- [ ] **Passo 5: commit** `git add packages apps && git commit -m "Give the bots account, contact and signal tools"`.

### Task 5: Dados na tela, peças e busca

**Arquivos:**
- Criar: `apps/web/src/lib/accounts/use-accounts.ts` e `.test.tsx`, `search.ts` e `search.test.ts`; `apps/web/src/pages/accounts/account-parts.tsx` e `.test.tsx`

**Interfaces:**
- Consome: `rpc.accounts`, `rpc.contacts` (como `pages/Board.tsx` usa `rpc.tickets` e `rpc.boards.subscribe`), TanStack Query, `useSpaceQueries` se o padrão do app exigir chave por workspace.
- Produz: `useAccounts(): { accounts: Account[]; contacts: Contact[]; loading: boolean; error: boolean; moveAccount(id, stage): Promise<void>; createAccount(input): Promise<void>; createContact(input): Promise<void>; setFit(id, fit): Promise<void> }`, com uma assinatura de `rpc.accounts.subscribe` que refaz a leitura a cada aviso e a cada batimento; `searchAccounts(accounts: Account[], query: string): Account[]` (nome e domínio, sem acento nem maiúsculas; busca em branco devolve tudo); em `account-parts.tsx`: `CompanyMark({ name })`, `SignalBadge({ count })` (chama + número; nada quando 0; nome acessível "Hot, N signals"), `FitLabel({ fit })` ("Fit", "Not a fit", ou "—" com nome acessível), `CommitteeStack({ names, total })` (até três avatares de iniciais com o nome, mais "+N" pelo total; "—" quando 0), `useStageLabel(): (stage: AccountStage) => string`.

- [ ] **Passo 1: testes que falham**: `use-accounts`: `it("loads accounts and contacts")`; `it("refetches when the stream signals a change")`; `it("moves an account and shows the new stage after the refetch")`; `it("surfaces a failed write as an error the caller can show")`; `search`: `it("ignores accents and case")`, `it("matches the domain")`, `it("returns everything for a blank query")`; peças: `it("shows nothing for zero hot signals")`, `it("names the signal count for screen readers")`, `it("shows a dash for an account never evaluated")`, `it("shows three avatars and the rest as +N")`, `it("shows a dash when the committee is empty")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/accounts apps/web/src/pages/accounts`. Esperado: FALHA.
- [ ] **Passo 3: implementar**, com `rpc` simulado nos testes (nenhuma rede).
- [ ] **Passo 4:** rodar os testes e `pnpm --filter @althius/web check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Read accounts from the API in the web app"`.

### Task 6: Tabelas de contas e de contatos

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/accounts-table.tsx`, `contacts-table.tsx` e os testes

**Interfaces:**
- Consome: `Account`, `Contact`, as peças da Tarefa 5, `Table*` de `@althius/ui-web/components/ui/table`.
- Produz: `AccountsTable({ accounts }: { accounts: Account[] })` (Company, Stage, Signals, Fit, Committee, Last signal); `ContactsTable({ contacts }: { contacts: Contact[] })` (Name, Role, Company, Channels, com um ícone lucide por canal presente e nome acessível).

- [ ] **Passo 1: testes que falham**: `it("lists the columns in order")`; `it("renders one row per account with its stage in words")`; `it("does not link the company name yet")`; `it("shows the last signal phrase or a dash")`; `it("lists contacts with their company")`; `it("shows only the channels a contact has")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**; o nome trunca em vez de quebrar linha, e o `Table` rola na horizontal dentro do próprio quadro.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the accounts and contacts tables"`.

### Task 7: Kanban

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/accounts-board.tsx` e `.test.tsx`

**Interfaces:**
- Consome: `ACCOUNT_STAGES`, `ASSIGNABLE_ACCOUNT_STAGES`, `Account`; as peças da Tarefa 5.
- Produz: `AccountsBoard({ accounts, onMove }: { accounts: Account[]; onMove: (accountId: string, stage: AccountStage) => void })`.

- [ ] **Passo 1: testes que falham**: `it("renders one column per stage in funnel order, each named with its count")` (seção "Hot, 2"); `it("moves a card from its stage menu")`; `it("moves a card dropped on another column")` (eventos `dragstart` e `drop` com `dataTransfer` falso); `it("ignores a drop on the card's own column")`; `it("keeps In CRM out of reach")` (opção desabilitada e soltar recusado); `it("makes cards draggable")`; `it("shows the signal badge, fit, committee and last signal on a card")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** com o `drag` nativo (tipo `application/x-althius-account` com o id) e um `NativeSelect` "Move to" por cartão, o caminho do teclado; colunas rolam na vertical e o conjunto, na horizontal; realce da coluna por token.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the accounts kanban"`.

### Task 8: Cadastro à mão e estados vazios

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/new-account-dialog.tsx`, `new-contact-dialog.tsx` e os testes

**Interfaces:**
- Consome: `useAccounts().createAccount` e `createContact`; `Dialog`, `Field`, `Input`, `NativeSelect`, `Button` do `@althius/ui-web`.
- Produz: `NewAccountDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange(open: boolean): void; onCreate(input: CreateAccountInput): Promise<void> })` (Name obrigatório, Website, Segment); `NewContactDialog({ open, onOpenChange, accounts, onCreate })` (Account, Name, Role, Email, Phone, LinkedIn); ambos mostram "Couldn't save. Try again." quando `onCreate` falha e não fecham.

- [ ] **Passo 1: testes que falham**: `it("requires a name")`; `it("submits the typed values and closes")`; `it("keeps the dialog open and shows the error when saving fails")`; `it("lets the person choose the account for a new contact")`; `it("accepts a website with scheme and path")` (o domínio é normalizado no servidor; a tela só envia o texto).
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** os dois diálogos.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add manual account and contact creation"`.

### Task 9: A página dentro do módulo

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/accounts-page.tsx` e `.test.tsx`
- Modificar: `apps/web/src/pages/shell/module-page.tsx` e `module-page.test.tsx`

**Interfaces:**
- Consome: tudo das Tarefas 5 a 8; `Tabs` (variante `line`), `ToggleGroup`, `Input`; `useSearchParams`.
- Produz: `AccountsPage()` (aba em `?tab=contacts`, ausente = Accounts; vista em `?view=kanban`, ausente = tabela; busca só na aba Accounts, em estado local; botão "New account" na aba Accounts e "New contact" na aba Contacts; estado vazio "No accounts yet" / "No contacts yet" com o botão); `ModulePage` mostra `<AccountsPage />` abaixo do título quando o módulo é `accounts`.

- [ ] **Passo 1: testes que falham** (com `MemoryRouter` e `rpc` simulado): `it("opens on Accounts as a table")`; `it("switches between Table and Kanban and keeps the view in the address")`; `it("falls back to the defaults for an unknown tab or view")`; `it("filters the table and the Kanban with the same search")`; `it("offers Clear search when nothing matches")`; `it("shows the empty state with a way to create the first account")`; `it("shows a move made in the Kanban in the table")`; `it("shows a new contact on the Contacts tab")`. Em `module-page.test.tsx`: o teste "só o título" passa a valer para `sequences` e `signals`; para `accounts`, `it("keeps the module title and shows the tabs")`.
- [ ] **Passo 2:** rodar `pnpm exec vitest run apps/web/src/pages/accounts apps/web/src/pages/shell/module-page.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3: implementar** a página e a ligação no `ModulePage`; a barra de ferramentas quebra linha em largura estreita.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages apps/web/src/lib` e o `check`. Esperado: PASSA.
- [ ] **Passo 5:** conferir **no navegador**, com a API local rodando e a conta de teste: workspace vazio, criar uma conta e um contato à mão, mover cartões (arrastar e menu), busca, tema escuro e claro, largura de celular, console sem erro; e chamar `account_create` e `signal_add` por um teste de integração da API para ver o Kanban mudar sozinho.
- [ ] **Passo 6: commit** `git add apps/web && git commit -m "Show accounts and the kanban in the module page"`.

### Task 10: Catálogos e verificação final

- [ ] **Passo 1:** `pnpm --filter @althius/web intl:extract` e `intl:compile`; traduzir todo texto novo no pt-BR (lista da seção "Textos novos"); nos demais idiomas só o que for seguro.
- [ ] **Passo 2:** `pnpm exec vitest run packages apps/api apps/web/src` (falhas antigas do Windows e as de tempo esgotado sob carga vão para o registro, com o nome do arquivo), `pnpm exec biome check` nos arquivos tocados e o `check` de cada pacote tocado.
- [ ] **Passo 3:** nenhum E2E cita a tela de Contas; **não** escrevo um novo sem poder rodá-lo. Registrar como pendência: antes de subir como PR entra o spec que abre `/app/contas` e captura tabela e Kanban.
- [ ] **Passo 4:** escrever `docs/superpowers/specs/2026-10-31-althius-fase4-registro.md` (o que ficou, rulings, pendências, **o que não foi verificado**: um bot de verdade usando as ferramentas com o modelo do Kauê), atualizar a memória do projeto e apagar o workspace do ledger.
- [ ] **Passo 5:** pedir ao Kauê que teste com o bot dele ("pesquise 5 empresas do ICP e cadastre com o comitê") e liste o que conferir na tela. Sem push.
