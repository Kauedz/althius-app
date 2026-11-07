# Althius, fase 3: casca e menu de módulos — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline, como nas fases 1 e 2). Os passos usam caixas `- [ ]`.

**Meta:** trocar a barra lateral "só de bots" do Althius pelo menu de módulos do Althius (Contas e Contatos, Sequências, Agentes, Sinais, Aprovações, Conexões, Configurações), sem mudar nenhuma URL que já existe.

**Arquitetura:** um registro pequeno de módulos diz qual módulo está ativo a partir da URL e do overlay aberto. A barra lateral ganha um menu de módulos logo abaixo do cabeçalho; a lista de bots aparece só em "Agentes". Os três módulos novos viram rotas dentro do próprio `ShellPage`, no lugar do chat, com uma página vazia (o conteúdo vem nas fases 4 a 7). Aprovações, Conexões e Configurações abrem as telas que o app já tem.

**Stack:** React 19, React Router, shadcn sobre Base UI (já vendorizado), ícones lucide que o app já usa, Lingui, Vitest com jsdom.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 5.

## Decisões que tomei e o Kauê pode corrigir

- **A ordem do menu é a do documento de design:** Contas e Contatos, Sequências, Agentes, Sinais, Aprovações, Conexões, Configurações.
- **A lista de bots só aparece em "Agentes".** Nos outros módulos a barra fica limpa.
- **Contas e Contatos, Sinais e Sequências abrem uma página vazia só com o título.** Assim você vê o menu inteiro agora, e o conteúdo chega nas fases 4 a 7. A alternativa seria esconder esses itens até a fase deles.
- **Aprovações abre as Configurações na seção "Confirmações".** O Althius não tem tela própria de aprovações; as pendentes aparecem no chat.
- **Conexões abre a tela de Integrações; Configurações abre as configurações.** Os dois saem do menu do usuário, para não ficarem duplicados.
- **"Onboarding com porcentagem" fica fora desta fase.** A porcentagem depende do ICP, que é do projeto 2. O Althius já guia o primeiro uso (pesquisa, modelo, primeiro bot).
- **Rodapé: usuário e escolha de tema** (claro, escuro, sistema). Tiro "Get the mobile app", porque não há app. "Invite friends" e "Docs" ficam como estão; é decisão sua se somem.
- **Nenhuma URL existente muda.** `/app`, `/app/<bot>` e `/app/g/<grupo>` continuam sendo Agentes. As novas são `/app/contas`, `/app/sinais` e `/app/sequencias`.

## Restrições globais

- Texto mínimo: cada nome de módulo é uma palavra ou duas, sem explicações. Todo texto novo passa por `<Trans>` e catálogos, com pt-BR traduzido (AGENTS.md).
- Ícones: só os do lucide que o app já usa; nada desenhado à mão.
- Cores só por tokens; componentes de `@althius/ui-web`; sem hex novo.
- Acessibilidade: o módulo ativo leva `aria-current="page"`; todo item tem nome curto.
- Testes determinísticos e sem rede. Sem push. Um commit por tarefa.

## Foco da revisão

- Links antigos (`/app/<bot>`, `/app/g/<grupo>`, `?settings=…`, `?integrations`) abrem o mesmo que antes e marcam o módulo certo. Testes nas Tarefas 1 e 3.
- `/app/contas`, `/app/sinais` e `/app/sequencias` **não** redirecionam para o primeiro bot nem são tomados como id de bot (`/app/:botId` vem depois). Tarefa 2.
- Trocar de espaço de trabalho mantém o módulo aberto. Tarefa 2.
- Menu recolhido (só ícones) e gaveta no celular mostram o menu, e a gaveta fecha ao escolher. Tarefa 3.
- Com um overlay aberto (Configurações, Integrações), o módulo correspondente fica marcado e os outros não. Tarefa 1.

---

### Task 1: Registro de módulos

**Arquivos:**
- Criar: `apps/web/src/lib/shell-modules.ts`, `apps/web/src/lib/shell-modules.test.ts`

**Interfaces:**
- Produz: `type ShellModuleId = "accounts" | "sequences" | "agents" | "signals" | "approvals" | "connections" | "settings"`; `SHELL_MODULES: readonly { id: ShellModuleId; kind: "page" | "overlay"; path?: string }[]` na ordem acima; `activeShellModule(pathname: string, overlay: ShellOverlay): ShellModuleId`.
- Consome: o tipo `ShellOverlay` de `apps/web/src/pages/shell-overlay.ts`.

- [ ] **Passo 1: testes que falham** em `shell-modules.test.ts`: `it("lists the seven modules in menu order")`; `it("treats the chat routes as Agentes")` (`/app`, `/app/abc123`, `/app/g/xyz`); `it("maps each new page route to its module")` (`/app/contas`, `/app/contas/qualquer`, `/app/sinais`, `/app/sequencias`); `it("marks the module an open overlay belongs to")` (integrations vira `connections`; settings com a seção `confirmations` vira `approvals`; qualquer outra seção vira `settings`; skills e mcp continuam em `agents`); `it("lets an overlay win over the route")`.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/shell-modules.test.ts`. Esperado: FALHA (módulo inexistente).
- [ ] **Passo 3: implementar** `shell-modules.ts`. Rotas `/app/contas`, `/app/sinais` e `/app/sequencias` têm prefixo reservado; tudo mais sob `/app` é Agentes.
- [ ] **Passo 4:** rodar o teste e `pnpm --filter @althius/web check`. Esperado: PASSA e sem erro de tipo.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Add the shell module registry"`.

### Task 2: Rotas e página dentro do ShellPage

**Arquivos:**
- Criar: `apps/web/src/pages/shell/module-page.tsx`, `apps/web/src/pages/shell/module-page.test.tsx`
- Modificar: `apps/web/src/App.tsx` (as três rotas, antes de `/app/:botId`), `apps/web/src/pages/Shell.tsx` (o `<main>` mostra `ModulePage` quando o módulo ativo é uma página nova; sem redirecionar para o primeiro bot), `apps/web/src/pages/shell/use-shell-navigation.ts` (se a regra do primeiro bot morar aqui)

**Interfaces:**
- Consome: `activeShellModule`, `ShellModuleId`.
- Produz: `ModulePage({ module }: { module: "accounts" | "sequences" | "signals" })`, com `<h1>` do nome do módulo e nada mais.

- [ ] **Passo 1: testes que falham**: `it("shows only the module title")` (um `h1`, sem texto explicativo); `it.each` dos três módulos com o nome certo; um teste de roteamento que renderiza `/app/contas` e confirma que o título aparece e que **nenhuma** navegação para `/app/<bot>` acontece, e que `/app/<id-de-bot>` ainda abre o chat.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** `ModulePage`; registrar as rotas; em `Shell.tsx`, trocar o conteúdo do `<main>` por `ModulePage` nesses módulos e pular o redirecionamento "sem bot ativo vai ao primeiro bot". Manter o resto do `ShellPage` montado, para o chat voltar no estado em que estava.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages` e `pnpm --filter @althius/web check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Open the new modules inside the shell"`.

### Task 3: Menu de módulos na barra lateral

**Arquivos:**
- Criar: `apps/web/src/pages/shell/module-menu.tsx`, `apps/web/src/pages/shell/module-menu.test.tsx`
- Modificar: `apps/web/src/pages/shell/shell-sidebar.tsx` (menu abaixo do cabeçalho; lista de bots, arquivados e busca só em Agentes), `apps/web/src/pages/Shell.tsx` (passar o módulo ativo e os abridores de overlay)

**Interfaces:**
- Consome: `SHELL_MODULES`, `ShellModuleId`; as funções `navigate`, `openSettings`, `openIntegrations` que a barra já recebe.
- Produz: `ModuleMenu({ active, mini, onSelect }: { active: ShellModuleId; mini: boolean; onSelect: (id: ShellModuleId) => void })`.

- [ ] **Passo 1: testes que falham**: `it("renders the seven modules in order with short names")`; `it("marks the active module with aria-current")`; `it("keeps names for screen readers when the sidebar is collapsed")`; `it("opens Settings at Confirmações for Aprovações")`; `it("opens Integrations for Conexões")`; `it("shows the bot roster only under Agentes")`; `it("closes the phone drawer after choosing a module")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** o menu (ícones lucide que o app já usa, um por módulo) e a integração com `ShellSidebar`.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages/shell apps/web/src/components` e o `check`. Esperado: PASSA.
- [ ] **Passo 5:** conferir **no navegador** (tema escuro e claro, barra aberta, recolhida e em largura de celular).
- [ ] **Passo 6: commit** `git add apps/web && git commit -m "Add the module menu to the sidebar"`.

### Task 4: Rodapé com usuário e tema

**Arquivos:**
- Modificar: `apps/web/src/components/SidebarFooter.tsx` e `SidebarFooter.test.tsx`, `apps/web/src/pages/shell/shell-sidebar.tsx`

**Interfaces:**
- Consome: a mesma preferência de aparência das Configurações, Geral (`UI_APPEARANCE_STORAGE_KEY` e as funções de `@althius/ui-tokens`).

- [ ] **Passo 1: testes que falham**: `it("offers light, dark and system")`; `it("saves the choice under the stored appearance key")`; `it("no longer offers Get the mobile app")`; `it("no longer repeats Connect apps and Settings")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** a escolha de tema no menu do usuário e remover as três entradas.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/components` e o `check`. Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Move the theme choice to the sidebar footer"`.

### Task 5: Catálogos e verificação final

- [ ] **Passo 1:** `pnpm --filter @althius/web intl:extract` e `intl:compile`; traduzir no pt-BR os nomes novos ("Contas e Contatos", "Sequências", "Agentes", "Sinais", "Aprovações", "Conexões", "Configurações" e os do tema) e nos demais idiomas só o que for seguro.
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src` (falhas antigas do Windows e as de tempo esgotado sob carga vão para o registro, com o nome do arquivo), `pnpm exec biome check` e o `check` de `web`.
- [ ] **Passo 3:** atualizar os E2E que citam o rodapé e a barra (`settings-shell`, `sidebar-*`); só atualizar, não rodar.
- [ ] **Passo 4:** listar ao Kauê o que conferir: o menu inteiro, cada item, o menu recolhido, o celular, os dois temas, e abrir um link antigo de bot. Sem push.
