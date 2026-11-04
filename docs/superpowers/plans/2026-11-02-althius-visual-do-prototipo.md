# Althius: visual do protótipo nas telas do app — plano

> **Para quem executa:** REQUIRED SUB-SKILL: superpowers:executing-plans (execução nativa, sem subagentes). Passos com caixas `- [ ]`.

**Objetivo:** as telas de Sinais, Sequências, Aprovações e Contas e Contatos ganham o visual do protótipo (cabeçalho com ícone e título em degradê, vitrine de Sinais, logo da empresa pelo favicon, página da sequência com editor de passos, variáveis e pré-visualização, letra à mão em poucos estados vazios), mantendo a estrutura do app (barra com bots no topo, módulos fixos embaixo, páginas dentro de `ModulePage`).

**Arquitetura:** só o que o backend já guarda vira tela nova. Duas mudanças pequenas de backend entram porque a tela depende delas: `accountDomain` no DTO da sequência (para o logo) e a troca de variáveis `{{...}}` por uma função única, usada na pré-visualização e no envio, para uma chave crua nunca sair numa mensagem. Janela de envio, limite diário, fuso e "Ativar de novo" ficam fora (item 5 do escopo aprovado).

**Stack:** React 19, Tailwind 4 (tokens semânticos), shadcn/ui sobre Base UI, Lingui, TanStack Query, Vitest (jsdom), zod 4, Prisma/Postgres.

**Spec:** pedido do Kauê de 2026-11-02 (nove imagens) e o protótipo `AppAlthius/projeto-althius-frontend/src` (`paginas/sinais/vitrine-pecas.tsx`, `paginas/sinais/pagina-sinais.tsx`, `paginas/sequencias.tsx`, `paginas/detalhe-sequencia.tsx`, `fonte/variaveis-do-passo.ts`, `index.css`). Não há documento de design à parte; as decisões estão em "Decisões" abaixo.

## Restrições globais

- Estrutura do app intacta. Cores só por tokens semânticos (`@althius/ui-tokens`); nada de hex no código nem `[var(--…)]` em classe. Componentes novos usam shadcn/ui já vendorado em `packages/ui-web`; ícones só lucide.
- Texto mínimo (AGENTS.md): títulos e rótulos do protótipo entram; parágrafos que explicam a interface não entram. Todo texto novo passa pelo Lingui, com pt-BR preenchido (0 faltando).
- Sem dependência nova. Indie Flower já está em `packages/ui-web` (`--font-hand`, `font-hand`) e só vale para anotações.
- Nada de variável de ambiente nova, migração nova ou chamada a serviço de terceiros no navegador.
- Só uma pessoa aprova uma sequência; só uma sequência `proposed` é editável.
- Commit só com caminhos explícitos (o Antigravity edita a mesma pasta). Nunca rodar a suíte de Playwright do desktop. Testes do web com `--maxWorkers=1`, em blocos por pasta se a execução inteira travar.

## Decisões (minhas, para o Kauê conferir)

- **Logo:** `useLinkFavicon` do app, que busca o ícone no servidor, com proteção SSRF e cache, e o navegador nunca fala com o site nem com serviço de ícones. Troca a ordem SVG, Google e `/favicon.ico` do protótipo; o Google ficaria sabendo quais domínios o Kauê acompanha.
- **Degradê:** novo token web `brandWarm` (`#FD6D1F`, o laranja do protótipo e hoje usado só como `statusWorking`); o degradê é `primary` até 45% e `brandWarm` até o fim, num utilitário `text-brand-gradient`.
- **Pré-visualização:** WhatsApp, LinkedIn e e-mail desenhados com tokens semânticos, sem as cores de marca de terceiros do protótipo.
- **Subtítulos de página** do protótipo (por exemplo "Acontecimentos que indicam…") ficam de fora pela regra de texto mínimo.
- **Sinal da semana:** o tipo do catálogo escolhido pela semana ISO, de forma determinística (sem aleatório), entre os tipos que ainda não têm monitor.
- **Prateleiras:** "Para o seu nicho" (segue o seletor de nicho que já existe), "Mais ativados" (tipos com monitor) e uma por família do catálogo. O catálogo de rotinas `Signal · …` e o fluxo de criar a rotina continuam os de hoje; o card abre um diálogo com agenda e bot.
- **Capas dos cards:** as quatro imagens do protótipo, escolhidas por semente do id do tipo.
- **Detalhe da sequência:** rota `/app/sequencias/:id`; a lista de Sequências e a de Aprovações levam a ela. Participantes são só chips de leitura.

## Review Focus

- Variável sem valor na hora do envio: o passo é recusado de forma definitiva (volta a pendente), nunca sai com `{{...}}` nem com buraco (T4).
- Empresa sem `domain`, favicon que não carrega ou resposta `null`: iniciais, nunca imagem quebrada (T2).
- Prateleira com 0 ou 1 card, teclado, arrasto e `prefers-reduced-motion` (T3).
- Sequência aprovada por outra pessoa enquanto a tela edita: salvar falha com o aviso padrão e a tela relê (T4).
- Sequência sem contato, passo sem contato e contato sem e-mail: a pré-visualização e o envio dizem o que falta (T4).

---

### Task 1: Degradê da marca, cabeçalho dos módulos e letra à mão

**Files:**
- Modify: `packages/ui-tokens/src/index.ts` (`WebColorTokens.brandWarm` e os dois overrides), `packages/ui-tokens/src/tokens.css` (gerado)
- Modify: `packages/ui-web/src/styles.css` (`--color-brand-warm`, `@utility text-brand-gradient`)
- Create: `apps/web/src/pages/shell/module-icons.ts`
- Modify: `apps/web/src/pages/shell/module-menu.tsx`, `apps/web/src/pages/shell/module-page.tsx`
- Modify: `apps/web/src/pages/approvals/approvals-page.tsx`, `apps/web/src/pages/sequences/sequences-page.tsx`, `apps/web/src/pages/signals/signals-page.tsx` (estado vazio à mão)
- Test: `packages/ui-tokens/src/appearance.test.ts`, `apps/web/src/pages/shell/module-page.test.tsx`, `approvals-page.test.tsx`

**Interfaces:**
- Produces: `MODULE_ICONS: Record<ShellModuleId, LucideIcon>` em `module-icons.ts`; token CSS `--brand-warm` e classe `text-brand-gradient`.

- [ ] **Step 1: testes (RED).** `webDarkTokens.brandWarm` e `webLightTokens.brandWarm` valem `#FD6D1F`, e `renderTokensCss()` contém `--brand-warm: #fd6d1f;`. `ModulePage` com `module="approvals"` mostra um `h1` "Approvals" com um ícone `aria-hidden` antes do texto e a classe `text-brand-gradient`. Estado vazio de Aprovações ("Nothing waiting for you") tem a classe `font-hand`.
- [ ] **Step 2: rodar e ver falhar** pelo motivo certo.
- [ ] **Step 3: implementar.** `brandWarm` só em `WebColorTokens`; rodar `pnpm --filter @althius/ui-tokens generate`. `module-icons.ts` recebe o mapa que hoje vive em `module-menu.tsx`. O `h1` do `ModulePage` vira ícone (lucide, `size-6`, `text-primary`) mais título em fonte `font-light` com `text-brand-gradient`, mantendo o `text-heading2`. Estados vazios de Aprovações, Sequências e "Meus sinais" ganham `font-hand` e `text-muted-foreground`.
- [ ] **Step 4: rodar** os testes do passo 1 e os de `pages/shell`, `ui-tokens` e `ui-web`: todos verdes.
- [ ] **Step 5: commit** só com esses caminhos.

### Task 2: Logo da empresa pelo favicon

**Files:**
- Modify: `apps/web/src/pages/accounts/account-parts.tsx` (`CompanyMark`), `accounts-table.tsx`, `accounts-board.tsx`, `account-page.tsx`
- Modify: `packages/contracts/src/sequences.ts` (`accountDomain`), `packages/db/src/sequences.ts` (`toSequenceDto` e o `include` da conta), fixtures de teste que montam `Sequence`
- Modify: `apps/web/src/pages/sequences/sequence-card.tsx` (marca da conta no cabeçalho quando `showAccount`)
- Test: `account-parts.test.tsx`, `accounts-table.test.tsx`, `packages/db/src/sequences.test.ts`

**Interfaces:**
- Produces: `CompanyMark({ name, domain, className })` com `domain?: string | null`; `Sequence.accountDomain: string | null`.
- Consumes: `useLinkFavicon(href)` de `@althius/chat-ui/web` (padrão de `PluginLogo`); classe `bg-favicon-plate`.

- [ ] **Step 1: testes (RED).** Com `LinkFaviconsContext` devolvendo `data:image/png;base64,…`, `CompanyMark name="Acme" domain="acme.com"` renderiza `img` com esse `src`; sem `domain`, sem ícone (`null`) ou depois do `onError`, mostra as iniciais; o `load` recebe `https://acme.com`. `toSequenceDto` devolve `accountDomain`. A tabela passa o `domain` da conta.
- [ ] **Step 2: rodar e ver falhar.**
- [ ] **Step 3: implementar.** `CompanyMark` fica `aria-hidden`; a imagem usa `rounded-[inherit]`, `bg-favicon-plate`, `object-contain` e `p-1`. `accountDomain` entra no schema como `z.string().nullable()` e nos fixtures.
- [ ] **Step 4: rodar** os testes dos arquivos tocados e `pages/accounts`, `pages/sequences`, `pages/approvals`, e `tsc` do contracts, db e web.
- [ ] **Step 5: commit.**

### Task 3: Vitrine de Sinais

**Files:**
- Create: `apps/web/src/assets/signals/cover-1.webp` a `cover-4.webp` (copiadas de `AppAlthius/.../src/assets/vitrine`)
- Create: `apps/web/src/pages/signals/signal-cover.tsx`, `signal-shelf.tsx`, `signal-card.tsx`, `signal-dialog.tsx`, `signal-of-the-week.tsx`, `my-signals.tsx`, `signal-shelves.ts`
- Modify: `apps/web/src/pages/signals/signals-page.tsx`, `packages/ui-web/src/styles.css` (capa com véu, brilho, prateleira 3D, com `prefers-reduced-motion`)
- Test: `signal-shelves.test.ts`, `signal-shelf.test.tsx`, `signal-card.test.tsx`, `signals-page.test.tsx` (atualizado)

**Interfaces:**
- Produces: `coverOf(id: string): { image: string; position: string }`; `signalOfTheWeek(types: SignalType[], monitoredNames: Set<string>, date: Date): SignalType | undefined`; `mostActive(types, monitors): SignalType[]`; `SignalShelf({ id, title, children })`.
- Consumes: `SIGNAL_TYPES`, `SIGNAL_FAMILIES`, `SIGNAL_NICHES` (`@althius/core/signal-catalog`), `useSignalMonitors`, `useAccounts`, `useSequences({ status: "active" })`, `CompanyMark`.

- [ ] **Step 1: testes (RED).** `signalOfTheWeek` é determinístico para a mesma semana ISO, troca na semana seguinte e ignora tipos já monitorados; `undefined` com lista vazia. `SignalShelf` com 0 e 1 card não quebra e não mostra setas ativas; setas, teclas ← → e clique num card lateral movem o centro (`aria-current`). A página mostra "Sinal da semana", "Últimas empresas detectadas" (as contas com `lastSignal` mais recentes, no máximo 4, com a marca da empresa), "Para o seu nicho", "Mais ativados" e "Meus sinais" com contagens de monitores ativos, contas quentes e sequências ativas; clicar no card abre o diálogo e `Add` chama `add` com o prompt de hoje (comportamento do `signals-page.test.tsx` atual preservado).
- [ ] **Step 2: rodar e ver falhar.**
- [ ] **Step 3: implementar.** Portar `Prateleira`, `CartaoDaVitrine`, `SinalDaSemana` e `PreviaDasDetectadas` do protótipo com nomes em inglês e tokens semânticos; o diálogo é o fluxo `CatalogCard` atual (agenda, bot, Add) dentro do `Dialog` do shadcn. O estado vazio de "Últimas empresas detectadas" é uma frase curta, sem parágrafo.
- [ ] **Step 4: rodar** `pages/signals` e `tsc` do web.
- [ ] **Step 5: commit.**

### Task 4: Variáveis do passo, compartilhadas pela tela e pelo envio

**Files:**
- Create: `packages/contracts/src/sequence-variables.ts` (exportada pelo índice), `sequence-variables.test.ts`
- Modify: `packages/adapters/src/sequence-dispatch.ts` e `sequence-dispatch.test.ts`

**Interfaces:**
- Produces: `SEQUENCE_VARIABLES: { name: string; group: "contact" | "account" | "sender"; token: string }[]` (as nove do protótipo: `primeiro_nome`, `nome`, `cargo`, `empresa`, `conta.nome`, `conta.segmento`, `contato.primeiro_nome`, `contato.cargo`, `remetente.nome`); `variableValue(name, data): string | null`; `renderSequenceText(text, data): string`; `missingVariables(text, data): string[]`; `VariableData = { account?: { name?, segment?, domain? }; contact?: { name?, role?, email? }; sender?: { name? } }`.
- Consumes (dispatch): a conta da sequência (`include: { account: true }`) e o nome de quem aprovou.

- [ ] **Step 1: testes (RED).** `primeiro_nome` de "Marina Costa" é "Marina"; `{{ nome }}` com espaços e caixa diferente resolve; nome desconhecido ou valor vazio dá `null`; `missingVariables` devolve sem repetição na ordem do texto. No despacho: assunto e corpo saem com os valores; passo com variável sem valor é recusado com `SequenceSendRefused` (o passo volta a pendente, nada é enviado, `sent` não conta) e o texto cru nunca chega ao remetente.
- [ ] **Step 2: rodar e ver falhar.**
- [ ] **Step 3: implementar** portando `variaveis-do-passo.ts` do protótipo; no despacho, renderizar assunto e corpo antes de `sender.send`, e recusar com o motivo `missing_variable` se `missingVariables` não for vazio.
- [ ] **Step 4: rodar** contracts, `packages/adapters/src/sequence-dispatch.test.ts` e `packages/adapters/src/unipile`.
- [ ] **Step 5: commit.**

### Task 5: Lista de Sequências e "Nova sequência"

**Files:**
- Create: `apps/web/src/pages/sequences/new-sequence-dialog.tsx`, `new-sequence-dialog.test.tsx`
- Modify: `apps/web/src/pages/sequences/sequences-page.tsx`, `sequence-card.tsx`, `apps/web/src/pages/approvals/approvals-page.tsx`, `apps/web/src/lib/sequences/use-sequences.ts` (`create`)
- Test: `sequences-page.test.tsx`, `sequence-card.test.tsx`

**Interfaces:**
- Produces: `useSequences().create(input: CreateSequenceInput): Promise<Sequence>`.
- Consumes: `rpc.sequences.create`, `useAccounts`.

- [ ] **Step 1: testes (RED).** Estado vazio com nota à mão e botão "New sequence"; o diálogo pede conta, nome e a primeira mensagem (canal, título, texto, assunto se e-mail) e chama `create`; ao criar, navega para `/app/sequencias/:id`. O cartão da lista vira uma linha com marca da empresa, nome, estado, passos e próximo passo, e leva ao detalhe. O painel de contas remetentes continua no alto.
- [ ] **Step 2: rodar e ver falhar.**
- [ ] **Step 3: implementar.** As ações do cartão (aprovar, rejeitar, pausar, retomar, encerrar) viram um componente `SequenceActions` reaproveitado pela lista e pelo detalhe.
- [ ] **Step 4: rodar** `pages/sequences` e `pages/approvals`.
- [ ] **Step 5: commit.**

### Task 6: Página da sequência (passos, variáveis, pré-visualização)

**Files:**
- Create: `apps/web/src/pages/sequences/sequence-page.tsx`, `step-list.tsx`, `step-editor.tsx`, `step-preview.tsx`, `variable-bar.tsx`, `sequence-draft.ts` e os testes de cada um
- Modify: `apps/web/src/pages/shell/module-page.tsx` (rota `/app/sequencias/:id`), `apps/web/src/lib/sequences/use-sequences.ts` (`useSequence(id)`), remover `sequence-editor.tsx` quando nada mais o usar

**Interfaces:**
- Produces: `StepDraft = { channel; contactId: string | null; delayDays: number; title; subject; body }`; `toStepInputs(drafts): SequenceStepInput[]` (a função que `SequenceEditor` já tem em `save`); `StepPreview({ step, data })` com `data: VariableData`; `useSequence(id)`.
- Consumes: `SEQUENCE_VARIABLES`, `renderSequenceText`, `missingVariables` (T4), `rpc.contacts.list`, `rpc.sequences.update`, `SequenceActions` e `CompanyMark` (T2 e T5).

- [ ] **Step 1: testes (RED).** Cabeçalho com marca da empresa, nome, estado, "N contatos participantes", "N steps" e link para a conta; regra de pausa numa linha. Lista de passos à esquerda com "Wait N business days" entre eles, passo selecionado destacado e "Add step" no fim; adicionar cria um passo de e-mail em branco que só salva depois de título e texto; subir, descer e excluir (o último não se exclui). Editor com abas E-mail, LinkedIn e WhatsApp (trocar de aba limpa o assunto fora do e-mail), "To:" com o contato do passo, barra de variáveis que insere o token na posição do cursor, alternância Editar e Pré-visualizar com variáveis preenchidas em destaque e as sem valor marcadas; a pré-visualização muda por canal. Salvar chama `sequences.update` com todos os passos e relê; erro mostra "Couldn't do it. Try again."; numa sequência que não é `proposed` os passos aparecem só para leitura, com a pré-visualização.
- [ ] **Step 2: rodar e ver falhar.**
- [ ] **Step 3: implementar** copiando a estrutura de `detalhe-sequencia.tsx` (`BarraVariaveis`, `PreviaCanal`, lista de passos e `ComposerStep`) com tokens semânticos, sem janela, anexos, destino real nem predecessor. O rascunho vive em `sequence-draft.ts` (puro, testado à parte).
- [ ] **Step 4: rodar** `pages/sequences` e `tsc` do web.
- [ ] **Step 5: commit.**

### Task 7: Fechamento

- [ ] Extrair o Lingui, preencher pt-BR com os pares msgid e msgstr (script em `.superpowers/`, como nas fases anteriores), conferir 0 faltando e compilar.
- [ ] Testes: web inteiro em blocos por pasta, mais contracts, adapters e api; `tsc` e Biome nos arquivos tocados.
- [ ] Conferir no navegador (Sinais, Sequências lista e detalhe, Aprovações, Contas com logos) em tema claro e escuro e em largura de celular; sem clicar em nada que envie mensagem de verdade nem crie rotina.
- [ ] Registro em `docs/superpowers/specs/2026-11-02-althius-visual-do-prototipo-registro.md` e memória atualizada.
