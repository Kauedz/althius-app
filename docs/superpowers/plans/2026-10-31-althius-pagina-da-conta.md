# Althius: página da conta — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline). Os passos usam caixas `- [ ]`.

**Meta:** clicar numa conta (na tabela ou no Kanban) abre o espaço dela, numa só rolagem, copiado do protótipo do Althius: cabeçalho, Sinais, Contatos, Interações, Comitê de Compra e Receita Federal. A seção Sequência entra com a fase de Sequências.

**Arquitetura:** copiar e adaptar `AppAlthius/projeto-althius-frontend/src/paginas/detalhe-conta.tsx` (778 linhas) e `comite-e-enriquecimento.tsx` (610). O que muda na cópia: cores `al-*` viram os tokens compartilhados, a camada de dados `fonte` vira `rpc` (como o resto de Contas), os textos passam por Lingui e a rota passa a ser `/app/contas/:accountId` dentro do módulo. Os dados que já existem (conta, contatos, sinais) entram primeiro; interações, papel no comitê e Receita Federal pedem tabelas e campos novos, sempre aditivos, no mesmo desenho de `packages/db/src/accounts.ts`.

**Stack:** React 19, React Router, TanStack Query, `@althius/ui-web`, Prisma, oRPC, Lingui, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 6, item 2. Protótipo: `paginas/detalhe-conta.tsx`, `paginas/comite-e-enriquecimento.tsx`, `paginas/sinais/conta-com-sinais.tsx`.

## Decisões que tomei e o Kauê pode corrigir

- **Cópia fiel do layout e da ordem das seções** do protótipo; só troco o que a arquitetura do app exige (cores, dados, textos, rota).
- **Fora desta página:** "Enviar ao CRM" e "Enriquecer comitê" (dependem de créditos, de Apollo/Clay e do envio ao CRM, que são do projeto 2) e a seção Sequência (fase 7). O botão "Buscar sinais de novo" também fica para a fase de Sinais.
- **Comitê:** o bot ou a pessoa marca o papel do contato (decisor, influenciador, campeão) como **sugerido**; a pessoa **aceita** ou **descarta**. Descartado não some do banco: sai da lista de aceitos e não é sugerido de novo.
- **Interações** são registradas à mão e por uma ferramenta do bot (`interaction_add`); a coluna "Último contato" da tabela de Contas passa a existir com elas.
- **Receita Federal** pela BrasilAPI (API pública de CNPJ), atrás de uma interface neutra, com teste offline por respostas gravadas; sem chave nem variável de ambiente. A conta ganha o campo CNPJ.
- **O nome da conta vira link** na tabela e no cartão do Kanban.
- **Arquivada continua acessível** pelo endereço, com um aviso curto e o botão Restaurar; as ações de escrita ficam desligadas.

## Restrições globais

- Textos mínimos e todos por Lingui (fonte em inglês, pt-BR traduzido); cores só por tokens; ícones lucide; `import type` no topo.
- Migrações só adicionam tabelas e colunas anuláveis. Todo acesso passa pelo workspace do ator; ferramentas dos bots só leem e escrevem o workspace da execução.
- Testes determinísticos e offline; de Postgres só os arquivos novos, nunca a suíte inteira contra o banco do `.env`.
- Commitar só caminhos explícitos. Sem push.

## Foco da revisão

- Link para conta de outro workspace ou inexistente mostra "não encontrada", sem vazar nada. Tarefa 1.
- Interação, decisão de comitê e atualização da Receita só em contas do workspace; arquivada recusa escrita. Tarefas 3, 4 e 5.
- Descartar um contato sugerido não o apaga e o bot não o sugere de novo (mesmo e-mail). Tarefa 4.
- A resposta da BrasilAPI com campos faltando, erro de rede ou CNPJ inválido não derruba a página nem grava lixo. Tarefa 5.
- A tela cabe em celular e a navegação por âncora (`#contatos`) rola até a seção. Conferência no navegador, Tarefa 6.

---

### Task 1: Rota, cabeçalho e links

**Arquivos:**
- Criar: `apps/web/src/pages/accounts/account-page.tsx` e teste, `apps/web/src/pages/accounts/account-section.tsx` (porte de `Secao`, `SecaoVazia`)
- Modificar: `packages/contracts/src/accounts.ts` e `rpc.ts` (`accounts.get`, `{ id }` → conta, inclui arquivada, com `createdByName`), `apps/api/src/routes/target-accounts.ts` e teste, `apps/web/src/pages/shell/module-page.tsx` (decide entre a lista e a conta pelo endereço), `accounts-table.tsx` e `accounts-board.tsx` (nome vira `Link`), `apps/web/src/lib/accounts/use-accounts.ts` (`useAccount(id)`)

**Interfaces:**
- Produz: `rpc.accounts.get`; `useAccount(id: string): { account?: Account; loading: boolean; notFound: boolean }`; `AccountPage({ accountId }: { accountId: string })` com cabeçalho (logo de iniciais, nome, domínio como link externo, segmento, selo de sinais, Fit, origem "Created by …") e a ordem de seções do protótipo.

- [ ] **Passo 1: testes que falham**: API: `it("gets an account of the space, archived or not")`, `it("answers not found for another space")`; página: `it("shows the header of the account")`, `it("shows a not-found page for an unknown id")`, `it("links the company name in the table and in the Kanban card")`, `it("keeps the back link to the list with its filters")`, `it("shows a short archived notice with Restore")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**, copiando o cabeçalho e as seções vazias do protótipo; `module-page.tsx` usa `useParams` para a conta.
- [ ] **Passo 4:** rodar os testes de `apps/api`, `apps/web/src/pages` e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** só dos caminhos tocados: `Add the account page with its header`.

### Task 2: Sinais e Contatos da conta

**Arquivos:**
- Modificar: `packages/contracts/src/accounts.ts` e `rpc.ts` (`signals.list { accountId }`), `packages/db/src/accounts.ts`, `apps/api/src/routes/target-accounts.ts`
- Criar: `apps/web/src/pages/accounts/account-signals.tsx` e `account-contacts.tsx` com testes

**Interfaces:**
- Produz: `SignalSchema { id; accountId; phrase; source|null; firedAt; valid: boolean }` e `rpc.signals.list`; `AccountSignals({ signals })` (lista com data e fonte, marca os válidos); `AccountContacts({ account, contacts })` (reusa `ContactsTable` sem a coluna Empresa e o botão "New contact" já com a conta escolhida).

- [ ] **Passo 1: testes que falham**: banco (Postgres, só este arquivo): `it("lists the signals of one account, newest first")`, `it("never lists the signals of another space")`; telas: `it("marks signals under 30 days as valid")`, `it("shows the empty state for no signals")`, `it("creates a contact already attached to this account")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** copiando `SinaisDaConta` e a seção de contatos.
- [ ] **Passo 4:** rodar os testes e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `Show signals and contacts on the account page`.

### Task 3: Interações

**Arquivos:**
- Modificar: `packages/db/prisma/schema.prisma` e nova migração `target_interactions`, contratos, `packages/db/src/accounts.ts`, rotas, `packages/adapters/src/account-tools.ts` e o registro das ferramentas (mesmos pontos de `account_create`), `account-parts`/tabela (coluna Último contato)
- Criar: `apps/web/src/pages/accounts/account-interactions.tsx` e teste, testes de banco e de ferramenta

**Interfaces:**
- Produz: tabela `target_interactions` (`id`, `spaceId`, `accountId`, `contactId?`, `kind` entre `email_sent|email_received|message_sent|call|meeting`, `occurredAt`, `note?`, autoria bot/usuário, segurança por linha); `InteractionSchema`; `rpc.interactions.list { accountId }` e `create`; ferramenta `interaction_add` (e `interaction_list`, só leitura); `Account.lastContactAt: string | null`; seção com linha do tempo e formulário, copiados de `ItemDeInteracao` e `FormularioDeInteracao`.

- [ ] **Passo 1: testes que falham**: banco: `it("hides interactions from another space")`, `it("derives the last contact from the newest interaction")`; API: `it("refuses to add an interaction to an archived account")`; ferramenta: `it("adds an interaction dated now by default")`, `it("refuses a contact that belongs to another account")`; tela: `it("lists interactions newest first")`, `it("adds one from the form")`; tabela: `it("shows Never when there is no contact yet")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**; migração aplicada ao banco de desenvolvimento só depois de conferir o alvo.
- [ ] **Passo 4:** rodar os testes e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `Record interactions on accounts`.

### Task 4: Comitê de compra

**Arquivos:**
- Modificar: schema e migração (`committeeRole`, `committeeStatus` anuláveis em `target_contacts`), contratos, `packages/db/src/accounts.ts`, rotas (`contacts.decide`), ferramentas (`contact_add` aceita o papel sugerido)
- Criar: `apps/web/src/pages/accounts/account-committee.tsx` e teste

**Interfaces:**
- Produz: `CommitteeRole = "decision_maker" | "influencer" | "champion"`; `CommitteeStatus = "suggested" | "accepted" | "discarded"`; `Contact` ganha `committeeRole` e `committeeStatus`; `rpc.contacts.decide { id; status: "accepted" | "discarded" }`; seção com os sugeridos (aceitar ou descartar) e os aceitos por papel, copiada de `SecaoComiteDeCompra` sem os botões de enriquecimento.

- [ ] **Passo 1: testes que falham**: banco/API: `it("accepts a suggested contact")`, `it("keeps a discarded contact out of the committee but in the database")`, `it("does not suggest a discarded e-mail again")`; ferramenta: `it("adds a contact as a suggested role")`; tela: `it("shows suggested contacts with Accept and Discard")`, `it("groups the accepted ones by role")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** e ajustar a pilha de avatares da tabela para contar só os aceitos.
- [ ] **Passo 4:** rodar os testes e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `Add the buying committee to accounts`.

### Task 5: Receita Federal

**Arquivos:**
- Modificar: schema e migração (`legalIdentifier` e `registryData` JSON anuláveis em `target_accounts`), contratos, rotas (`accounts.refreshRegistry`)
- Criar: `packages/adapters/src/company-registry.ts` (interface `CompanyRegistryProvider` e adaptador `BrasilApiRegistry`) com teste de conformidade offline e respostas gravadas inventadas; `apps/web/src/pages/accounts/account-registry.tsx` e teste

**Interfaces:**
- Produz: `interface CompanyRegistryProvider { lookup(cnpj: string): Promise<CompanyRegistry | null> }`; `CompanyRegistry { legalName; tradeName?; status; openedAt?; mainActivity?; city?; state? }`; `normalizeCnpj(input): string | null` (14 dígitos com dígito verificador); a seção mostra os dados e "Refresh".

- [ ] **Passo 1: testes que falham**: `it("validates the CNPJ check digits")`; `it("maps a full BrasilAPI answer")`; `it("tolerates missing fields")`; `it("returns null for an unknown CNPJ and throws a retryable error on network failure")` (com `fetch` simulado); API: `it("refuses an invalid CNPJ before any request")`, `it("stores the registry data on the account")`; tela: `it("asks for the CNPJ when there is none")`, `it("shows the registry data")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**, carregando o adaptador só quando a rota é chamada.
- [ ] **Passo 4:** rodar os testes e os `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `Show the company registry on the account page`.

### Task 6: Catálogos e verificação

- [ ] **Passo 1:** `pnpm --filter @althius/web intl:extract` e `intl:compile`; traduzir todo texto novo no pt-BR.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src apps/api/src/target-accounts.test.ts packages/contracts` e os testes novos de `packages/db` e `packages/adapters`; `pnpm exec biome check` nos arquivos tocados e o `check` de cada pacote tocado.
- [ ] **Passo 3:** conferir **no navegador**, lado a lado com o protótipo: abrir uma conta pela tabela e pelo Kanban, cada seção, aceitar e descartar um contato, registrar uma interação, atualizar a Receita, celular e os dois temas.
- [ ] **Passo 4:** `docs/superpowers/specs/2026-10-31-althius-pagina-da-conta-registro.md` e memória do projeto. Sem push.
