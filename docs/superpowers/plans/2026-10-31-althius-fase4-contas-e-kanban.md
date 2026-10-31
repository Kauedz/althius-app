# Althius, fase 4: Contas e Kanban — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline, como nas fases 1 a 3). Os passos usam caixas `- [ ]`.

**Meta:** trocar a página vazia de "Contas e Contatos" por uma tela real, com dados simulados: abas Contas, Contatos e Descobertas; em Contas, tabela e Kanban dos oito estágios, com selo de sinais, aderência e a pilha de avatares do comitê.

**Arquitetura:** uma fonte de dados simulada (uma interface pequena, uma implementação, estado em memória) alimenta três vistas. A tela é uma página dentro do `ModulePage` que a fase 3 criou; abas e vista ficam no endereço (`?tab=`, `?view=`), sem rota nova. Quando o motor real existir (projeto 2), só a fonte troca.

**Stack:** React 19, React Router, shadcn sobre Base UI (`Tabs`, `Table`, `Badge`, `ToggleGroup`, `NativeSelect`, `Input` já vendorizados em `@rakazo/ui-web`), lucide, Lingui, Vitest com jsdom.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 6, item 1; protótipo em `AppAlthius/projeto-althius-frontend` (`paginas/contas.tsx`, `kanban-de-contas.tsx`, `fonte/estagios-de-prospeccao.ts`).

## Decisões que tomei e o Kauê pode corrigir

- **Dados inventados.** Empresas, pessoas e domínios (`*.example`) fictícios. O protótipo usava marcas reais; o `AGENTS.md` manda tratar o repositório como público e usar dados falsos. Sem logos: iniciais num círculo.
- **Só o que a tela precisa.** Contas tem busca e a troca Tabela/Kanban. Ficam de fora filtros, ordenação, importar e exportar CSV, arquivadas, criar em lote e "Nova conta" do protótipo: cada um precisa do motor real para fazer sentido.
- **Kanban:** arrasta o cartão ou escolhe o estágio num menu (teclado). **"No CRM" não recebe cartão à mão**: no protótipo só o envio ao CRM leva uma conta até lá, e esse envio é do projeto 2. Os cartões que já começam lá ficam lá.
- **O nome da conta ainda não abre a página da conta** (fase 5). Sem link morto.
- **"Quente" = sinal disparado há menos de 30 dias**, a regra do protótipo; no instante dos 30 dias o sinal deixa de valer.
- **A demo vive na página carregada:** mover um cartão vale até recarregar a página, inclusive se você sair do módulo e voltar.
- **Descobertas:** lista curta com "Aceitar" (vira conta em Descoberta) e "Descartar". O protótipo tem 1.200 linhas aqui, ligadas a busca real e créditos.
- **Comitê** = os contatos da conta, em até três avatares de iniciais e "+N".

## Textos novos e por que existem (AGENTS.md)

Abas: Accounts, Contacts, Discoveries. Vista: Table, Kanban. Colunas da tabela: Company, Stage, Signals, Fit, Committee, Last signal; do contato: Name, Role, Company, Channels. Estágios: Discovery, Hot, Fit, Reaching out, Replied, Meeting, In CRM, Discarded. Aderência: Fit, Not a fit. Controles: Search accounts, Move to, Accept, Dismiss. Vazios, só quando a lista acaba: No accounts match (com Clear search) e No discoveries. Cada um é rótulo de dado ou de controle; não há frase explicando a tela. O selo de sinais mostra só o número; o nome acessível ("Hot, 3 signals") não aparece na tela.

## Restrições globais

- Cores só por tokens (`primary` rosa para o que é quente, `muted-foreground` para o secundário); nada de hex. Componentes de `@rakazo/ui-web`; ícones lucide.
- Todo texto visível por Lingui (fonte em inglês, pt-BR traduzido, 0 faltando); nomes acessíveis curtos.
- `import type` no topo; sem variável de ambiente nova; sem dependência nova (arrastar usa o `drag` nativo).
- Testes determinísticos e sem rede; a data de hoje entra por parâmetro. Sem push. Um commit por tarefa.

## Foco da revisão

- Busca sem acento e sem diferença de maiúsculas ("logistica" acha "Logística"); busca vazia mostra tudo; sem resultado mostra a saída "Clear search". Tarefas 2 e 5.
- Sinal com 29 dias e 23 horas conta; com 30 dias exatos não. Conta sem sinal, sem avaliação de aderência ou sem contatos mostra "—" e nenhum selo. Tarefas 1 e 2.
- Soltar o cartão na própria coluna não faz nada; "In CRM" recusa soltar e some do menu de destino. Tarefa 3.
- Mover no Kanban aparece na Tabela; sair do módulo e voltar mantém o movimento. Tarefa 5.
- `?tab=` ou `?view=` desconhecidos caem nos padrões, sem erro. Tarefa 5.
- Largura de celular: a barra de ferramentas quebra linha e a tabela e o Kanban rolam na horizontal, a página não. Conferência no navegador, Tarefa 5.

---

### Task 1: Fonte simulada de contas

**Arquivos:**
- Criar: `apps/web/src/lib/accounts/types.ts`, `stages.ts`, `demo-source.ts`, `use-accounts.ts`, `demo-source.test.ts`, `use-accounts.test.tsx`

**Interfaces:**
- Produz (`stages.ts`): `ACCOUNT_STAGES = ["discovery","hot","fit","reaching_out","replied","meeting","in_crm","discarded"] as const`; `type AccountStage`; `isAccountStage(value: unknown): value is AccountStage`; `CRM_STAGE: AccountStage` (`"in_crm"`).
- Produz (`types.ts`): `Fit = "fit" | "not_fit"`; `Account { id; name; domain; segment: string; fit?: Fit; stage: AccountStage; hotSignals: number; lastSignal?: { phrase: string; firedAt: string }; committee: string[] }` (o comitê guarda os nomes dos contatos; a contagem é `committee.length`); `Contact { id; accountId; accountName; name; role; channels: { email: boolean; phone: boolean; linkedin: boolean } }`; `Discovery { id; name; domain; segment; fitLevel: "high" | "medium" | "low"; signalPhrase }`; `AccountsSnapshot { accounts; contacts; discoveries }`; `AccountsSource { getSnapshot(): AccountsSnapshot; subscribe(listener: () => void): () => void; moveStage(accountId: string, stage: AccountStage): boolean; acceptDiscovery(id: string): void; dismissDiscovery(id: string): void }`.
- Produz (`demo-source.ts`): `SIGNAL_VALIDITY_DAYS = 30`; `isSignalValid(firedAt: string, today: Date): boolean`; `createDemoAccountsSource(today: Date): AccountsSource`; `getDemoAccountsSource(): AccountsSource` (um só, criado na primeira chamada com a data de agora); `resetDemoAccountsSource(): void` (só para testes).
- Produz (`use-accounts.ts`): `useAccounts(): AccountsSnapshot & Pick<AccountsSource, "moveStage" | "acceptDiscovery" | "dismissDiscovery">`, sobre `useSyncExternalStore`.

- [ ] **Passo 1: testes que falham** em `demo-source.test.ts`: `it("seeds every stage with at least one account")`; `it("counts a signal as valid until its 30th day")` (`isSignalValid` com 29 dias e 23 h → `true`; 30 dias exatos → `false`; data futura → `false`); `it("keeps the last signal of an account whose signals all expired")` (`hotSignals` 0, `lastSignal` presente); `it("seeds accounts with no signal, with no fit evaluation and with no contacts")`; `it("lists the contacts of an account as its committee")`; `it("moves an account and notifies subscribers")`; `it("refuses to move an account into In CRM")` (devolve `false`, não notifica, estágio igual); `it("keeps the snapshot object until something changes")`; `it("accepting a discovery adds an account in Discovery and removes the discovery")`; `it("dismissing a discovery removes it")`; `it("invents every company: all domains end in .example")`. Em `use-accounts.test.tsx`: `it("re-renders when an account moves")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/accounts`. Esperado: FALHA (módulos inexistentes).
- [ ] **Passo 3: implementar** os quatro arquivos. Semente: 12 contas inventadas espalhadas pelos oito estágios (uma em "In CRM", uma em "Discarded", uma com `fit` indefinido, uma "not_fit"), cerca de 30 contatos, 4 descobertas; as datas dos sinais saem de `today` (por exemplo hoje −2, −9, −29 e −41 dias). O snapshot é imutável e só é trocado quando algo muda.
- [ ] **Passo 4:** rodar o teste e `pnpm --filter @rakazo/web check`. Esperado: PASSA e sem erro de tipo.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the simulated accounts source"`.

### Task 2: Peças compartilhadas e tabela de contas

**Arquivos:**
- Criar: `apps/web/src/lib/accounts/search.ts` e `search.test.ts`; `apps/web/src/pages/accounts/account-parts.tsx`, `accounts-table.tsx` e os testes dos dois

**Interfaces:**
- Consome: `Account`, `AccountStage`, `Fit` da Tarefa 1; `Table*` de `@rakazo/ui-web/components/ui/table`; `Badge`.
- Produz: `searchAccounts(accounts: Account[], query: string): Account[]` (nome e domínio, sem acento nem maiúsculas; busca em branco devolve tudo); em `account-parts.tsx`: `CompanyMark({ name })` (iniciais num círculo, decorativo), `SignalBadge({ count })` (chama + número; nada quando 0; nome acessível "Hot, N signals"), `FitLabel({ fit? })` ("Fit", "Not a fit" ou "—" com nome acessível), `CommitteeStack({ names })` (até três avatares de iniciais, cada um com o nome, mais "+N"; "—" quando vazio), `useStageLabel(): (stage: AccountStage) => string` (o nome traduzido do estágio, pelo Lingui); `AccountsTable({ accounts }: { accounts: Account[] })` com as colunas Company, Stage, Signals, Fit, Committee, Last signal.

- [ ] **Passo 1: testes que falham**: em `search.test.ts`, `it("ignores accents and case")`, `it("matches the domain")`, `it("returns everything for a blank query")`; nas peças, `it("shows nothing for zero hot signals")`, `it("names the signal count for screen readers")`, `it("shows a dash for an account that was never evaluated")`, `it("shows three avatars and the rest as +N")`, `it("shows a dash when the committee is empty")`; na tabela, `it("lists the columns in order")`, `it("renders one row per account with its stage in words")`, `it("does not link the company name yet")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/accounts apps/web/src/pages/accounts`. Esperado: FALHA.
- [ ] **Passo 3: implementar**. A tabela rola na horizontal dentro do próprio quadro (o `Table` já faz); o nome da empresa trunca em vez de quebrar a linha.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the accounts table"`.

### Task 3: Kanban

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/accounts-board.tsx` e `accounts-board.test.tsx`

**Interfaces:**
- Consome: `ACCOUNT_STAGES`, `CRM_STAGE`, `isAccountStage`, `Account`; `useStageLabel`, `CompanyMark`, `SignalBadge`, `FitLabel`, `CommitteeStack` da Tarefa 2.
- Produz: `AccountsBoard({ accounts, onMove }: { accounts: Account[]; onMove: (accountId: string, stage: AccountStage) => void })`.

- [ ] **Passo 1: testes que falham**: `it("renders one column per stage in funnel order, each named with its count")` (seção com nome "Hot, 2"); `it("moves a card from its stage menu")`; `it("moves a card dropped on another column")` (eventos `dragstart` e `drop` com um `dataTransfer` falso); `it("ignores a drop on the card's own column")`; `it("keeps In CRM out of reach")` (opção desabilitada no menu e soltar recusado, o `onMove` não é chamado); `it("makes cards draggable")`; `it("shows the signal badge, fit, committee and last signal on the card")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** com o `drag` nativo (tipo `application/x-althius-account` guardando o id) e um `NativeSelect` "Move to" por cartão, que é o caminho do teclado. As colunas rolam na vertical e o conjunto, na horizontal; a coluna sob o cartão ganha realce por token.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the accounts kanban"`.

### Task 4: Contatos e Descobertas

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/contacts-table.tsx`, `discoveries-list.tsx` e os testes

**Interfaces:**
- Consome: `Contact`, `Discovery`, `CompanyMark`.
- Produz: `ContactsTable({ contacts }: { contacts: Contact[] })` (Name, Role, Company, Channels, com um ícone lucide por canal disponível e nome acessível); `DiscoveriesList({ discoveries, onAccept, onDismiss }: { discoveries: Discovery[]; onAccept: (id: string) => void; onDismiss: (id: string) => void })`.

- [ ] **Passo 1: testes que falham**: `it("lists contacts with their company")`; `it("shows only the channels a contact has")`; `it("calls onAccept with the discovery id")` e `it("calls onDismiss with the discovery id")` (botões "Accept <empresa>" e "Dismiss <empresa>"); `it("shows the signal that surfaced each discovery")`; `it("says so when there are no discoveries")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** os dois componentes.
- [ ] **Passo 4:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the contacts and discoveries tabs"`.

### Task 5: A página dentro do módulo

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/accounts-page.tsx` e `accounts-page.test.tsx`
- Modificar: `apps/web/src/pages/shell/module-page.tsx` e `module-page.test.tsx`

**Interfaces:**
- Consome: `useAccounts`, `searchAccounts`, `AccountsTable`, `AccountsBoard`, `ContactsTable`, `DiscoveriesList`; `Tabs` (variante `line`), `ToggleGroup`, `Input`; `useSearchParams`.
- Produz: `AccountsPage()` (abas em `?tab=contacts|discoveries`, ausente = Accounts; vista em `?view=kanban`, ausente = tabela; busca só na aba Accounts, valor em estado local); `ModulePage` passa a mostrar `<AccountsPage />` abaixo do título quando o módulo é `accounts`.

- [ ] **Passo 1: testes que falham**: em `accounts-page.test.tsx` (com `MemoryRouter` e `resetDemoAccountsSource()` no `beforeEach`): `it("opens on Accounts as a table")`; `it("switches between Table and Kanban and keeps the view in the address")`; `it("falls back to the defaults for an unknown tab or view")`; `it("filters the table and the Kanban with the same search")`; `it("offers Clear search when nothing matches")`; `it("shows a move made in the Kanban in the table")`; `it("keeps a move after leaving the page and coming back")` (desmonta e monta de novo); `it("accepting a discovery adds an account to Accounts")`. Em `module-page.test.tsx`: o teste "só o título" passa a valer para `sequences` e `signals`; para `accounts`, `it("keeps the module title and shows the tabs")`; o render passa a ficar dentro de `MemoryRouter`.
- [ ] **Passo 2:** rodar `pnpm exec vitest run apps/web/src/pages/accounts apps/web/src/pages/shell/module-page.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3: implementar** a página e a ligação no `ModulePage`. A barra de ferramentas (busca e a troca Tabela/Kanban) quebra linha em largura estreita; o botão do menu do celular continua como está.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages apps/web/src/lib` e o `check`. Esperado: PASSA.
- [ ] **Passo 5:** conferir **no navegador** com a conta local de teste: as três abas, tabela e Kanban, arrastar um cartão, mover pelo menu, busca com e sem resultado, tema escuro e claro, largura de celular, sem erro no console.
- [ ] **Passo 6: commit** `git add apps/web && git commit -m "Show accounts and the kanban in the module page"`.

### Task 6: Catálogos e verificação final

- [ ] **Passo 1:** `pnpm --filter @rakazo/web intl:extract` e `intl:compile`; traduzir no pt-BR todos os textos novos (Contas, Contatos, Descobertas, Tabela, Kanban, Empresa, Estágio, Sinais, Fit, Não fit, Comitê, Último sinal, Nome, Cargo, Canais, Mover para, Buscar contas, Aceitar, Descartar, "Nenhuma conta encontrada", "Limpar busca", "Nenhuma descoberta" e os oito estágios); nos demais idiomas só o que for seguro.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src` (falhas antigas do Windows e as de tempo esgotado sob carga vão para o registro, com o nome do arquivo), `pnpm exec biome check` nos arquivos tocados e o `check` de `web`.
- [ ] **Passo 3:** nenhum E2E cita a tela de Contas; **não** escrevo um novo sem poder rodá-lo. Registrar como pendência: antes de subir como PR, entra o spec que abre `/app/contas` e captura tabela e Kanban para a descrição.
- [ ] **Passo 4:** escrever `docs/superpowers/specs/2026-10-31-althius-fase4-registro.md` (o que ficou, rulings, pendências), atualizar a memória do projeto e apagar o workspace do ledger.
- [ ] **Passo 5:** listar ao Kauê o que conferir: as três abas, a tabela, o Kanban (arrastar e menu), a busca, o celular, os dois temas. Sem push.
