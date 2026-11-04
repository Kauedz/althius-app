# Althius: Contas e Contatos igual ao protótipo — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline). Os passos usam caixas `- [ ]`.

**Meta:** levar a tela de Contas e Contatos da fase 4 para o layout e os controles do protótipo do Althius (`AppAlthius/projeto-althius-frontend`: `paginas/contas.tsx`, `contatos.tsx`, `modulo-contas-e-contatos.tsx`), com dados reais.

**Arquitetura:** filtros e ordenação são funções puras no cliente sobre a lista que a API já devolve (até 500 contas). Arquivar e importar precisam do servidor: uma coluna nova (`archivedAt`), rotas de arquivar, restaurar e importar, e os mesmos serviços de `packages/db` que a API e os bots já usam. A tela troca só o que o protótipo mostra de diferente.

**Stack:** React 19, TanStack Query, `@althius/ui-web` (Popover, Checkbox, RadioGroup, Select, Table, Badge), Prisma, oRPC, Lingui, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 6, item 1; plano anterior `2026-10-31-althius-fase4-contas-e-kanban.md`.

## O que o protótipo tem e a tela de hoje não tem

| Protótipo | Hoje | Neste plano |
| --- | --- | --- |
| Colunas Empresa, Quente, Aderência, Contatos, Último sinal, Segmento, Último contato | Empresa, Estágio, Sinais, Fit, Comitê, Último sinal | Tarefa 2 (exceto Último contato) |
| Menu Filtros (Aderência, Segmento, Sinal, Contatos), chips, "Limpar tudo", "N de M contas" | só busca | Tarefa 1 |
| Ordenar por Prioridade, Último sinal, Contatos | sem ordenação | Tarefa 1 |
| Exportar CSV | não | Tarefa 3 |
| Importar CSV | não | Tarefa 4 (versão simples) |
| Contas arquivadas, restaurar | não | Tarefa 5 |
| Aba Descobertas | não | **fora** |
| Criar Sequências em lote a partir da seleção | não | **fora** |
| Coluna Último contato | não | **fora** |

## Decisões que tomei e o Kauê pode corrigir

- **A tabela segue o protótipo e perde a coluna Estágio.** O estágio fica no Kanban, que é a vista dele. Se você quiser o estágio também na tabela, é uma coluna a mais.
- **Prioridade:** quentes primeiro, depois Fit, Não fit e não avaliada, como no protótipo (ADR 0007). Dentro de cada grupo, pelo nome.
- **Fora, e por quê:** "Último contato" depende de interações, que nascem com a página da conta (fase 5); "Criar Sequências" depende de sequências (fase 7); Descobertas depende do motor de busca. Cada uma entra quando sua dependência existir.
- **Importar CSV, versão simples:** colunas fixas (Empresa, Site, Segmento, e opcionalmente Fit), até 1000 linhas por arquivo, dedupe por domínio, relatório de criadas, já existentes e recusadas. O fluxo completo do protótipo (mapeamento de colunas, prévia, decisões por contato) fica para quando houver necessidade real.
- **Exportar CSV protege contra injeção de fórmula:** células que começam com `=`, `+`, `-` ou `@` saem com um apóstrofo na frente.
- **Arquivar não apaga:** uma conta arquivada some das listas, buscas, Kanban e ferramentas dos bots até ser restaurada, e leva o histórico. Apagar de vez não entra.
- **Filtros e ordem moram no endereço** (`?fit=`, `?segment=`, `?signal=`, `?contacts=`, `?order=`), como a vista e a aba, para link e botão voltar funcionarem.

## Restrições globais

- Textos mínimos e todos por Lingui, com pt-BR traduzido; só rótulos de controle e de dado.
- Cores só por tokens; componentes de `@althius/ui-web`; ícones lucide; `import type` no topo.
- Migração só adiciona uma coluna anulável (`archivedAt`), segura para a versão anterior.
- Todo acesso passa pelo workspace do ator; o servidor limita o CSV importado em tamanho e linhas.
- Testes determinísticos e offline; testes de Postgres só dos arquivos novos e **nunca a suíte inteira contra o banco do `.env`**.
- Sem push. Um commit por tarefa.

## Foco da revisão

- Filtros combinam em E entre grupos e em OU dentro do grupo de Aderência e de Segmento; "sem filtro" mostra tudo; limpar tudo volta ao padrão. Tarefa 1.
- A ordem por Prioridade põe a conta quente e não avaliada antes da fria com Fit. Tarefa 1.
- O CSV exportado respeita o recorte (busca e filtros), escapa aspas, vírgulas e quebras de linha, e neutraliza fórmulas. Tarefa 3.
- Importar o mesmo arquivo duas vezes não duplica nada; linha sem nome ou com domínio inválido é recusada com o motivo; arquivo grande demais é recusado antes de gravar. Tarefa 4.
- Conta arquivada não aparece na lista, no Kanban, na busca nem em `account_list`; restaurar a traz de volta no mesmo estágio; arquivar conta de outro workspace é recusado. Tarefa 5.
- Em celular, a barra de filtros quebra linha e a tabela rola na horizontal. Conferência no navegador, Tarefa 6.

---

### Task 1: Filtros e ordenação

**Arquivos:**
- Criar: `apps/web/src/lib/accounts/filters.ts` e `filters.test.ts`, `apps/web/src/pages/accounts/filters-menu.tsx` e `filters-menu.test.tsx`
- Modificar: `apps/web/src/pages/accounts/accounts-page.tsx` e seu teste

**Interfaces:**
- Produz (`filters.ts`): `interface AccountFilters { fit: Fit[]; segments: string[]; signal?: "with" | "without"; contacts?: "with" | "without" }`; `type AccountOrder = "priority" | "last-signal" | "contacts"`; `filterAccounts(accounts: Account[], filters: AccountFilters): Account[]`; `sortAccounts(accounts: Account[], order: AccountOrder): Account[]` (cópia ordenada, estável, desempate pelo nome); `readFilters(params: URLSearchParams): { filters: AccountFilters; order: AccountOrder }` (valores desconhecidos caem no padrão); `writeFilters(params, filters, order): URLSearchParams`; `segmentsOf(accounts): string[]` (segmentos distintos em ordem alfabética, sem acento).
- Produz (`filters-menu.tsx`): `FiltersMenu({ accounts, filters, onChange, onClear })`, um Popover com os quatro grupos, o contador de filtros ativos no botão e os chips removíveis abaixo da barra.

- [ ] **Passo 1: testes que falham**: `it("filters by fit with OR inside the group")`; `it("combines groups with AND")`; `it("treats an account with no fit evaluation as its own case")` (só aparece sem filtro de Fit); `it("filters by with or without signals and contacts")`; `it("sorts by priority: hot first, then fit, not fit, not evaluated")`; `it("breaks ties by name")`; `it("sorts by last signal, newest first, accounts without signal last")`; `it("falls back to the defaults for unknown address values")`; `it("round-trips the filters through the address")`; no menu: `it("counts the active filters on the button")`, `it("removes one filter from its chip")`, `it("clears everything")`; na página: `it("shows N of M accounts when filtered")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/accounts/filters.test.ts apps/web/src/pages/accounts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** `filters.ts`, o menu e a ligação na página (a busca continua local e soma com os filtros).
- [ ] **Passo 4:** rodar os testes e `pnpm --filter @althius/web check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add filters and sorting to the accounts list"`.

### Task 2: Colunas e visual do protótipo

**Arquivos:**
- Modificar: `apps/web/src/pages/accounts/accounts-table.tsx` e seu teste, `account-parts.tsx` se uma peça mudar de forma

**Interfaces:**
- Consome: `Account`, `SignalBadge`, `FitLabel`, `CommitteeStack`.
- Produz: `AccountsTable` com as colunas Company, Hot, Fit, Contacts, Last signal e Segment, cabeçalho fixo na rolagem vertical e primeira coluna fixa na horizontal; "Hot" mostra o selo de sinais, "Contacts" mostra a pilha de avatares e o número; linhas compactas separadas só por filete.

- [ ] **Passo 1: testes que falham**: `it("lists the prototype columns in order")` (Company, Hot, Fit, Contacts, Last signal, Segment); `it("shows the contact count beside the avatar stack")`; `it("shows the segment or a dash")`; `it("keeps the header and the company column sticky")` (classes `sticky` presentes).
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**, comparando no navegador com o protótipo rodando lado a lado (espaçamentos, peso do texto, alinhamento).
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Match the accounts table to the prototype"`.

### Task 3: Exportar CSV

**Arquivos:**
- Criar: `apps/web/src/lib/accounts/csv.ts` e `csv.test.ts`
- Modificar: `accounts-page.tsx` e seu teste

**Interfaces:**
- Produz: `accountsToCsv(accounts: Account[]): string` (cabeçalho Empresa, Site, Segmento, Fit, Contatos, Quente, Último sinal; aspas duplas escapadas; células que começam com `=`, `+`, `-` ou `@` recebem um apóstrofo; quebras de linha `\r\n`); `downloadCsv(filename: string, content: string): void` (Blob e âncora, no navegador).

- [ ] **Passo 1: testes que falham**: `it("writes the header and one line per account")`; `it("quotes commas, quotes and line breaks")`; `it("neutralizes cells that start like a formula")`; `it("exports only what the list shows")` (na página, com filtro ativo); `it("hides the button when the list is empty")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** `csv.ts` e o botão "Export CSV".
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Export the accounts list as CSV"`.

### Task 4: Importar CSV (versão simples)

**Arquivos:**
- Modificar: `packages/contracts/src/accounts.ts` e `rpc.ts` (rota `accounts.import`), `packages/db/src/accounts.ts`, `apps/api/src/routes/target-accounts.ts`
- Criar: `packages/db/src/accounts-import.ts` e `accounts-import.postgres.test.ts`, `apps/web/src/lib/accounts/csv-import.ts` e teste, `apps/web/src/pages/accounts/import-dialog.tsx` e teste

**Interfaces:**
- Produz (contratos): `ImportAccountsInput { rows: { name: string; domain?: string; segment?: string; fit?: Fit }[] }` (1 a 1000 linhas); `ImportAccountsOutput { created: number; existing: number; rejected: { row: number; reason: string }[] }`; `rpc.accounts.import`.
- Produz (db): `importAccounts(prisma, spaceId, rows, creator): Promise<ImportAccountsOutput>` usando `createAccount` linha a linha (domínio repetido conta como existente; nome vazio ou domínio inválido vira recusada com o motivo).
- Produz (web): `parseAccountsCsv(text: string): { rows: ImportRow[]; problems: string[] }` (cabeçalho reconhecido sem acento nem caixa: Empresa ou Nome, Site ou Domínio, Segmento, Fit; separador vírgula ou ponto e vírgula; aspas); `ImportDialog({ open, onOpenChange, onImport })` com seleção do arquivo, resumo do resultado e a lista de recusadas.

- [ ] **Passo 1: testes que falham**: `parseAccountsCsv`: `it("reads comma and semicolon files")`, `it("recognizes the headers without accents or case")`, `it("handles quoted fields with commas and line breaks")`, `it("reports a missing name column")`, `it("rejects a file over 1000 rows before sending")`; `importAccounts` (Postgres, só este arquivo): `it("creates new accounts and counts existing domains")`, `it("is safe to run twice")`, `it("rejects rows without a name or with a bad domain, with the reason")`, `it("never touches another space")`; API: `it("refuses more than 1000 rows")`; diálogo: `it("shows created, existing and rejected counts")`.
- [ ] **Passo 2:** rodar os testes (o de Postgres com `VERIFY_DATABASE=1`, **só** `packages/db/src/accounts-import`, num banco descartável se possível). Esperado: FALHA.
- [ ] **Passo 3: implementar** contratos, serviço, rota, parser e diálogo; o botão "Import CSV" abre o diálogo.
- [ ] **Passo 4:** rodar os testes e os `check` de `contracts`, `db`, `api` e `web`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add packages apps && git commit -m "Import accounts from a CSV file"`.

### Task 5: Arquivar e restaurar

**Arquivos:**
- Modificar: `packages/db/prisma/schema.prisma` e nova migração (`archivedAt TIMESTAMP(3)` anulável em `target_accounts`, mais índice `(spaceId, archivedAt)`), `packages/contracts/src/accounts.ts` e `rpc.ts`, `packages/db/src/accounts.ts`, `apps/api/src/routes/target-accounts.ts`, `packages/adapters/src/account-tools.ts`, a tela
- Criar: testes de cada camada

**Interfaces:**
- Produz: `Account` ganha `archivedAt: string | null`; `ListAccountsInput` ganha `archived?: boolean` (padrão `false`); `rpc.accounts.archive` e `rpc.accounts.restore` (`{ id }`, devolvem a conta); `listAccountRows` exclui arquivadas, salvo `archived: true`; `account_list` (bots) nunca devolve arquivadas; a tela ganha o botão "Archived" que alterna para a lista de arquivadas, com "Restore" por linha, e "Archive" no menu da linha.

- [ ] **Passo 1: testes que falham**: db (Postgres, só estes arquivos): `it("hides archived accounts from the default list")`, `it("lists only archived ones when asked")`, `it("restores to the same stage")`, `it("does not archive an account of another space")`; API: `it("archives and restores through the router")`; ferramenta: `it("account_list skips archived accounts")`; tela: `it("archives from the row menu and the account leaves the list")`, `it("restores from the archived view")`.
- [ ] **Passo 2:** `pnpm --filter @althius/db generate` e rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** a migração (aplicar com `pnpm --filter @althius/db migrate` no banco de desenvolvimento **depois** de conferir o alvo), o serviço, as rotas, o filtro das ferramentas e a tela.
- [ ] **Passo 4:** rodar os testes e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add packages apps && git commit -m "Archive and restore accounts"`.

### Task 6: Contatos, catálogos e verificação

- [ ] **Passo 1:** na aba Contatos, só a busca (nome, cargo, empresa) e a ordenação por nome, empresa e cargo; o resto do protótipo (persona, último contato) depende da fase 5. Testes: `it("searches contacts by name, role and company")`; `it("sorts contacts by company")`.
- [ ] **Passo 2:** `pnpm --filter @althius/web intl:extract` e `intl:compile`; traduzir no pt-BR todo texto novo (Filtros, Limpar tudo, Prioridade, Com sinal, Sem sinal, Com contatos, Sem contatos, Exportar CSV, Importar CSV, Arquivadas, Restaurar, Arquivar e as mensagens do relatório de importação).
- [ ] **Passo 3:** `pnpm exec vitest run apps/web/src` (falhas antigas do Windows e as de `EBUSY` sob carga vão para o registro), `pnpm exec biome check` nos arquivos tocados e o `check` de cada pacote tocado.
- [ ] **Passo 4:** conferir **no navegador**, com a API local e a conta de teste, lado a lado com o protótipo: tabela, filtros, ordenação, exportar, importar um arquivo pequeno, arquivar e restaurar, tema escuro e claro e largura de celular.
- [ ] **Passo 5:** escrever `docs/superpowers/specs/2026-10-31-althius-contas-paridade-registro.md` e atualizar a memória do projeto. Sem push.
