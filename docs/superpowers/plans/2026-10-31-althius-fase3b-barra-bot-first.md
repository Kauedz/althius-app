# Althius, fase 3b: barra com os bots em primeiro lugar — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline). Os passos usam caixas `- [ ]`.

**Meta:** os bots aparecem sempre no topo da barra lateral, em todas as telas; as páginas de trabalho (Contas e Contatos, Sequências, Sinais, Aprovações) ficam fixas embaixo da lista; "Agentes", "Conexões" e "Configurações" saem do menu de módulos.

**Arquitetura:** corrige a fase 3. O registro de módulos passa a ter só as quatro páginas de trabalho, e "nenhum módulo" significa o chat. A lista de bots deixa de depender do módulo aberto. O menu de módulos sai de baixo do cabeçalho e fica entre a lista e o rodapé. Configurações volta para o menu do nome do usuário, onde estava antes da fase 3.

**Stack:** React 19, React Router, shadcn sobre Base UI, lucide, Lingui, Vitest com jsdom.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 5 (a tabela de módulos muda: Agentes, Conexões e Configurações deixam de ser módulos). Pedido do Kauê em 2026-10-31: "bot first".

## Decisões que tomei e o Kauê pode corrigir

- **Os quatro módulos ficam embaixo, sem título**, separados da lista por um filete. Na barra recolhida e no celular é o mesmo arranjo: avatares no topo, quatro ícones embaixo.
- **Clicar num bot dentro de uma página de trabalho volta ao chat dele.** A página não "segura" a tela.
- **Conexões continua como o botão "Connect apps" do rodapé** (que já existe com a barra aberta); com a barra recolhida, volta a linha "Connect apps" no menu do usuário, como no Althius original.
- **O tema continua no menu do usuário** (fase 3, tarefa 4). Só Configurações e a linha recolhida de Conexões voltam.
- **Aprovações continua abrindo Configurações, seção Confirmações.**

## Restrições globais

- Texto mínimo: nenhum título de grupo, nenhuma explicação. Textos já existentes; nada novo no catálogo.
- Ícones lucide que o app já usa; cores só por tokens; `import type` no topo.
- Testes determinísticos, sem rede; E2E só atualizados, não rodados. Sem push. Um commit por tarefa.

## Foco da revisão

- `/app`, `/app/<bot>`, `/app/g/<grupo>`, `?settings=…` e `?integrations` abrem o mesmo que antes e **nenhum módulo** fica marcado nesses casos (exceto Aprovações em `?settings=confirmations`). Tarefa 1.
- Com `/app/contas` aberto a lista de bots continua inteira, com busca e arquivados, e clicar num bot abre o chat sem recarregar. Tarefa 2.
- A lista rola sozinha quando há muitos bots e os quatro módulos continuam visíveis embaixo. Conferência no navegador, Tarefa 4.
- Barra recolhida e gaveta do celular: nomes acessíveis mantidos; a gaveta fecha ao escolher módulo ou bot. Tarefa 2.
- Configurações abre pelo menu do nome, com a barra aberta e recolhida. Tarefa 3.

---

### Task 1: Registro de módulos só com as páginas de trabalho

**Arquivos:**
- Modificar: `apps/web/src/lib/shell-modules.ts` e `shell-modules.test.ts`

**Interfaces:**
- Produz: `type ShellModuleId = "accounts" | "sequences" | "signals" | "approvals"`; `SHELL_MODULES` com esses quatro, nessa ordem; `activeShellModule(pathname: string, overlay: ShellOverlay): ShellModuleId | null` (`null` = chat, inclusive com Configurações ou Integrações abertas, exceto a seção `confirmations`, que marca `approvals`); `moduleAction(id: ShellModuleId): ModuleAction` (sem o parâmetro `agentsRoute`); `routeModulePage`, `suspendOnModulePage` e `ShellPageModuleId` seguem como estão.

- [ ] **Passo 1: ajustar os testes primeiro**: `it("lists the four work modules in menu order")`; `it("treats chat routes, Settings and Integrations as no module")`; `it("marks Approvals for the confirmations section")`; manter os de rotas (`/app/contas`, `/app/contas/qualquer`, `/app/sinais`, `/app/sequencias`, e `/app/contasfoo` como chat).
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src/lib/shell-modules.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar** as mudanças do bloco Interfaces.
- [ ] **Passo 4:** rodar o teste (o `check` de tipos só fecha na Tarefa 2, que ajusta os consumidores). Esperado: PASSA.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Keep only the work modules in the module registry"`.

### Task 2: Bots sempre à vista, módulos embaixo

**Arquivos:**
- Modificar: `apps/web/src/pages/shell/module-menu.tsx` e `module-menu.test.tsx`, `apps/web/src/pages/shell/shell-sidebar.tsx`, `apps/web/src/pages/Shell.tsx`

**Interfaces:**
- Consome: `ShellModuleId`, `SHELL_MODULES`, `activeShellModule`, `moduleAction` da Tarefa 1.
- Produz: `ModuleMenu({ active, mini, onSelect }: { active: ShellModuleId | null; mini: boolean; onSelect: (id: ShellModuleId) => void })` com quatro linhas; `ShellSidebar` sem a prop `showRoster`.

- [ ] **Passo 1: testes que falham** em `module-menu.test.tsx`: `it("renders the four work modules in order")`; `it("marks no row when the chat is open")`; `it("keeps names for screen readers when collapsed")`; `it("opens Settings at Confirmações for Approvals")`. Se montar o `ShellSidebar` num teste exigir muitas props, a ordem "lista de bots antes dos módulos" fica na conferência do navegador (registrar como `Ruling:`).
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar**: tirar Agentes, Conexões e Configurações do `ModuleMenu` e dos ícones; no `ShellSidebar` remover o `ModuleMenu` de baixo do cabeçalho e renderizá-lo depois da área rolável da lista, com um filete acima; mostrar a lista, a busca e os arquivados sempre (apagar `showRoster` e o ramo que a escondia); em `Shell.tsx` ajustar `selectModule` e `activeModule` aos tipos novos. A área "chat escondido enquanto uma página está aberta" não muda.
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages apps/web/src/lib` e `pnpm --filter @althius/web check`. Esperado: PASSA e sem erro de tipo.
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Show the bot roster on every screen and pin the work modules below it"`.

### Task 3: Configurações volta ao menu do nome

**Arquivos:**
- Modificar: `apps/web/src/components/SidebarFooter.tsx` e `SidebarFooter.test.tsx`, `apps/web/src/pages/shell/shell-sidebar.tsx`, `apps/web/e2e/helpers.ts`, `settings-shell.spec.ts`, `artifacts-tab.spec.ts`, `auth-lifecycle.spec.ts`

**Interfaces:**
- Produz: o menu do usuário volta a ter a linha "Settings" (todos os modos) e, só com a barra recolhida, "Connect apps"; `SidebarFooter` recebe de novo `onSettings: () => void`.

- [ ] **Passo 1: testes que falham**: `it("offers Settings in the user menu")` e `it("offers Connect apps in the user menu only when collapsed")`; manter os testes do tema e do "sem app mobile".
- [ ] **Passo 2:** rodar `pnpm exec vitest run apps/web/src/components`. Esperado: FALHA.
- [ ] **Passo 3: implementar** (é, em parte, desfazer o commit `8a6f7095`, mantendo o seletor de tema e a ausência de "Get the mobile app"); `shell-sidebar.tsx` volta a passar `onSettings` que abre `openSettings("general")`.
- [ ] **Passo 4:** atualizar os E2E que eu havia mudado na fase 3 para abrirem Configurações pelo `user-menu-trigger` de novo (só atualizar, não rodar).
- [ ] **Passo 5:** rodar os testes e o `check`. Esperado: PASSA.
- [ ] **Passo 6: commit** `git add apps/web && git commit -m "Put Settings back in the user menu"`.

### Task 4: Catálogos, verificação e registro

- [ ] **Passo 1:** `pnpm --filter @althius/web intl:extract` e `intl:compile`; pt-BR sem textos faltando (os de "Agents" e "Connections" ficam obsoletos).
- [ ] **Passo 2:** `pnpm exec vitest run apps/web/src` (falhas antigas do Windows e as de tempo esgotado sob carga vão para o registro), `pnpm exec biome check` nos arquivos tocados e o `check` de `web`.
- [ ] **Passo 3:** conferir **no navegador** com a conta local de teste: bots no topo em `/app` e em `/app/contas`, clicar num bot a partir de Contas, módulos fixos embaixo com muitos bots, barra recolhida, largura de celular, tema escuro e claro, Configurações pelo menu do nome.
- [ ] **Passo 4:** acrescentar uma seção "Fase 3b" a `docs/superpowers/specs/2026-10-30-althius-fase3-registro.md` e atualizar a memória do projeto; commitar. Sem push.
