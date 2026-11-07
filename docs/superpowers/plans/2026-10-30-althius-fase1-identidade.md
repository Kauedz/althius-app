# Althius, fase 1: identidade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O app abre como Althius, e quem inspecionar a página vê só Althius: cores, fonte Oswald, logo, nome, favicons e nomes técnicos visíveis no navegador, nos temas escuro e claro.

**Architecture:** As cores entram só pelo gerador de `packages/ui-tokens` (paletas semânticas escura e clara, que geram o `tokens.css`), com os valores do manual de marca v2.0. A fonte entra por `@fontsource` no `ui-web`. O logo é um componente SVG novo. O nome troca nos textos visíveis, nos catálogos de tradução (por script) e no manifesto; classes de CSS, chaves salvas, atributos e cabeçalhos que o navegador mostra também trocam; dois testes de guarda impedem o "Althius" visível de voltar.

**Tech Stack:** TypeScript, Tailwind 4, Lingui, `pofile-ts`, `sharp`, Vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md` (seções 3, 4, 8 e 12, fase 1) e o manual de marca v2.0 (PDF do Kauê).

## Global Constraints

- **Commit local por tarefa** no repositório privado (`origin`); **sem push** até o Kauê pedir. Nunca versionar `.env`.
- Cores **só** pelo gerador de `packages/ui-tokens`; nenhum hex solto em componente (`AGENTS.md`).
- **Valores do manual** (capítulos 6 e 11): grafite `#131313`, osso `#F4F4F4`, rosa sinal `#F7054F`, laranja sinal `#FD6D1F`, brasa `#FF4F2C`, grafite 2 `#212121` (superfície), grafite 3 `#353535` (filete), névoa `#8E8E8E`, cinza `#C1C1C1`; funcionais sucesso `#2E7D5B`, atenção `#C79A1F`, erro `#C0392B`; gradiente de 100° com rosa de 0 a 45% e laranja a 100%. **Fundo padrão grafite.** Rosa e laranja são sinal: no máximo cerca de 10% de uma tela.
- Texto sobre fundo precisa de **4,5:1**. Onde o valor do manual não passa como texto (sucesso e erro sobre grafite), usar o valor do manual em preenchimento e uma variante mais clara só para texto, anotada no registro.
- Barra lateral **escura no tema escuro e clara no tema claro** (o Kauê pediu a lateral clara no claro depois da primeira versão, que a deixava escura nos dois).
- Fonte: Oswald (200, 300, 400, 500, 600) para tudo; Indie Flower só em anotação manuscrita. Nenhuma terceira fonte.
- Logo pela malha do manual (altura do Λ 6x, largura 5,1x, ponto 1,5x, folga do ponto 0,3x, folga até a palavra 4x, palavra 3,2x). **Favicon e ícone com 32 px ou menos usam só o Λ, sem ponto.**
- **Nomes visíveis no navegador mudam para Althius:** textos, classes de CSS, chaves salvas, atributos `data-*` e cabeçalhos HTTP. **Ficam como estão** só os nomes que o navegador não mostra: pacotes `@althius/*` e seus imports, variáveis de ambiente `ALTHIUS_*` e nomes de pastas.
- **Não haverá app desktop nem app mobile.** Site de marketing (`apps/www`) e conjunto de avatares ficam fora desta fase.
- Textos novos em português do Brasil; `import type` no topo; sem variável de ambiente nova.
- Raio dos botões e campos: **mantém o do protótipo** (arredondado); o manual manda raio 0, e mudar é um valor só (`RADIUS`), fica para depois.

## Review Focus

1. Contraste: texto sobre o rosa do botão primário, texto "mutado" e texto de sucesso e erro, nos dois temas (mínimo 4,5:1).
2. Texto com "Althius" dentro de plural ou marcador do Lingui: o catálogo troca só a palavra e mantém `{0}`, `<0>` e as formas plurais.
3. Nenhuma classe, chave salva, atributo ou cabeçalho `althius` sobra no código que vai ao navegador, e os imports `@althius/` e as variáveis `ALTHIUS_*` seguem intactos.
4. Favicons com as dimensões certas, `.ico` válido, e sem ponto em 16 e 32 px.
5. O `tokens.css` em disco igual ao que o gerador produz (o teste existente trava isso).

---

### Task 1: Paleta Althius nos tokens

**Files:**
- Modify: `packages/ui-tokens/src/index.ts` (`darkTokens` linha 67, `lightTokens` linha 111, `webDarkOverrides` linha 167, `webLightOverrides` linha 209)
- Regenerate: `packages/ui-tokens/src/tokens.css` (`pnpm --filter @althius/ui-tokens generate`)
- Create: `packages/ui-tokens/src/althius-palette.test.ts`
- Modify: `packages/ui-tokens/src/appearance.test.ts` (só expectativas que fixem os valores antigos)

**Interfaces:**
- Produces: `darkTokens`, `lightTokens`, `webDarkTokens`, `webLightTokens` com os valores Althius; as chaves de `ColorTokens` não mudam.

- [ ] **Step 1: Write the failing test** `althius-palette.test.ts`, com um `contrast(a, b)` local (razão de luminância WCAG):
  - `it("uses the manual's dark palette")`: `darkTokens.background === "#131313"`, `card === "#212121"`, `foreground === "#F4F4F4"`, `border === "#353535"`, `mutedForeground === "#8E8E8E"`, `primary === "#F7054F"`, `primaryForeground === "#131313"`, `ring === "#F7054F"`, `destructiveFill === "#C0392B"`.
  - `it("uses osso and grafite in the light palette")`: `lightTokens.background === "#F4F4F4"`, `foreground === "#131313"`, `primary === "#F7054F"`, `primaryForeground === "#131313"`.
  - `it("keeps the sidebar dark in both themes")`: `sidebar` é `#131313` e `sidebarForeground` é `#F4F4F4` no escuro e no claro.
  - `it("reads at least 4.5:1 where text sits on a fill")`, em cada tema: `foreground` sobre `background`, `primaryForeground` sobre `primary`, `mutedForeground` sobre `background`, `sidebarForeground` sobre `sidebar`, `destructive` (texto) sobre `background`, `success` (texto) sobre `background`.
  - `it("starts in the dark theme")`: a preferência padrão de aparência resolve para escuro (hoje é `system`; trocar o padrão e atualizar o que depender).

- [ ] **Step 2: Run** `pnpm exec vitest run packages/ui-tokens`. Expected: FAIL nas expectativas de valor.

- [ ] **Step 3: Implement** os valores nos quatro objetos. Escuro: `dialog "#212121"`, `popover "#212121"`, `cardForeground` e `popoverForeground "#F4F4F4"`, `muted "#212121"`, `faintForeground "#8E8E8E"`, `accent "#353535"`, `accentForeground "#F4F4F4"`, `input "#353535"`, `destructiveForeground "#F4F4F4"`, `link "#F7054F"`, `warning "#C79A1F"`, `statusWorking "#FD6D1F"`, `sidebarBorder "#353535"`, `sidebarAccent "#212121"`, `sidebarAccentForeground "#F4F4F4"`; `success` e `destructive` (texto) com a variante mais clara que alcance 4,5:1, e o valor do manual em preenchimento (`destructiveFill`). Claro: `dialog "#FFFFFF"`, `popover "#FFFFFF"`, `card "#FFFFFF"`, `cardForeground`/`popoverForeground "#131313"`, `muted "#F7F7F7"`, `mutedForeground "#5F5F5F"`, `faintForeground "#767676"`, `accent "#F7F7F7"`, `accentForeground "#131313"`, `border "#E2E2E2"`, `input "#DCDCDC"`, `link "#C40340"`, `warning "#8A6200"`, `destructive "#C0392B"`, `destructiveFill "#C0392B"`, `destructiveForeground "#FFFFFF"`, `success "#2E7D5B"`, `statusWorking "#FD6D1F"`, e a barra lateral escura como no escuro. Os demais tokens ficam como estão, salvo se um teste de contraste falhar; nesse caso ajustar o menor número de valores e registrar.

- [ ] **Step 4: Run** `pnpm --filter @althius/ui-tokens generate` e depois `pnpm exec vitest run packages/ui-tokens`. Expected: PASS, incluindo o teste que compara `tokens.css` com o gerador. Corrigir só expectativas antigas de valor no `appearance.test.ts`.

- [ ] **Step 5: Commit** `git add packages/ui-tokens && git commit -m "Apply the Althius palette to the shared tokens"`.

---

### Task 2: Fonte Oswald

**Files:**
- Modify: `packages/ui-web/package.json` (dependências), `packages/ui-web/src/styles.css` (`@theme`, linha 10)
- Create: `packages/ui-web/src/brand-font.test.ts`

**Interfaces:**
- Produces: `--font-sans` e `--font-heading` com Oswald; `--font-hand` com Indie Flower.

- [ ] **Step 1: Write the failing test** `brand-font.test.ts`, lendo `styles.css` como texto: `it("sets Oswald as the sans and heading font")` (`--font-sans` e `--font-heading` começam com `"Oswald"`); `it("imports the Oswald weights from the manual")` (importa os pesos 200, 300, 400, 500 e 600); `it("keeps Indie Flower for handwriting only")` (`--font-hand` começa com `"Indie Flower"`, e `--font-sans` não o contém).
- [ ] **Step 2: Run** `pnpm exec vitest run packages/ui-web/src/brand-font.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** adicionando `@fontsource/oswald` e `@fontsource/indie-flower` ao `ui-web` com `pnpm --filter @althius/ui-web add -E`, os `@import "@fontsource/oswald/{200,300,400,500,600}.css"` e `@import "@fontsource/indie-flower/400.css"` no topo de `styles.css`, e no `@theme`: `--font-sans: "Oswald", "Arial Narrow", sans-serif;`, `--font-heading` igual, `--font-hand: "Indie Flower", "Segoe Script", cursive;`. Manter `--font-mono`.
- [ ] **Step 4: Run** o mesmo teste e `pnpm exec vitest run packages/ui-web`. Expected: PASS.
- [ ] **Step 5: Commit** `git add packages/ui-web pnpm-lock.yaml && git commit -m "Set Oswald as the web font"`.

---

### Task 3: Logo e ícones

**Files:**
- Create: `packages/ui-web/src/althius-logo.tsx`, `packages/ui-web/src/althius-logo.test.tsx`
- Modify: `packages/ui-web/src/index.ts` (exportar), `apps/web/src/pages/Auth.tsx` (cabeçalho com o logo)
- Modify: `packages/ui-tokens/scripts/export-brand.ts`
- Regenerate: ícones de `apps/web/public`

**Interfaces:**
- Produces: `AlthiusMark({ className }: { className?: string })` e `AlthiusLogo({ className }: { className?: string })`, ambos SVG com `role="img"` e `aria-label="Althius"`; a haste usa `currentColor` e o ponto usa `var(--primary)`.

- [ ] **Step 1: Write the failing test** `althius-logo.test.tsx`: `it("renders an accessible Althius mark")` (`getByRole("img", { name: "Althius" })`); `it("draws the wordmark only in the full logo")` (`AlthiusLogo` contém o texto `ALTHIUS`, `AlthiusMark` não); `it("colors the dot with the primary token")` (o círculo usa `var(--primary)`, nunca um hex).
- [ ] **Step 2: Run** `pnpm exec vitest run packages/ui-web/src/althius-logo.test.tsx`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** os dois componentes pela malha do manual (Λ de altura 6 e largura 5,1 na unidade da haste, ponto de 1,5 de diâmetro a 0,3 da haste, acima e à direita, palavra ALTHIUS em Oswald 600 com folga de 4 e altura 3,2). Exportar de `index.ts`. No `Auth.tsx`, trocar o cabeçalho de marca atual por `<AlthiusLogo />`.
- [ ] **Step 4: Rewrite `export-brand.ts`** para rasterizar o símbolo (SVG em texto, Λ em `#F4F4F4`, ponto em `#F7054F`) sobre grafite, com cantos arredondados, gravando em `apps/web/public`: `favicon-16x16.png` e `favicon-32x32.png` **só com o Λ, sem ponto**; `favicon.png` (128), `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` **com o ponto**; e `favicon.ico` com quadros de 16, 32 e 48 (os de 16 e 32 sem ponto). Remover as saídas de `apps/www`, `apps/mobile` e `apps/desktop`.
- [ ] **Step 5: Run** `pnpm --filter @althius/ui-tokens export:brand`, depois um script de uma linha com `sharp` que imprime a largura e a altura de cada PNG gerado e o número de quadros do `.ico`. Expected: tamanhos 16, 32, 128, 180, 192 e 512, e `favicon.ico` com 3 quadros. Abrir `icon-512.png` e `favicon-32x32.png` e conferir o desenho (com ponto no 512, sem ponto no 32).
- [ ] **Step 6: Run** `pnpm exec vitest run packages/ui-web` e `pnpm --filter @althius/web check`. Expected: PASS e sem erro de tipo.
- [ ] **Step 7: Commit** `git add packages/ui-web packages/ui-tokens apps/web && git commit -m "Add the Althius logo and regenerate the brand icons"`.

---

### Task 4: Nome Althius no texto visível

**Files:**
- Modify: strings visíveis em `apps/web/src` (24 arquivos, 49 ocorrências), `apps/web/index.html` (título e `apple-mobile-web-app-title`), `apps/web/src/pwa/plugin.ts` (`name` e `short_name`), texto visível de e-mail em `apps/api/src` (por exemplo `marketing-email.ts`)
- Modify: `apps/web/src/locales/*/messages.po` (14 idiomas, por script)
- Create: `apps/web/src/lib/brand-name.test.ts`
- Scratch (fora do repo): `rename-brand-po.cjs`

**Interfaces:**
- Consumes: `parsePo` e `stringifyPo` de `pofile-ts` com `{ foldLength: 0 }` (ciclo idêntico, verificado).

- [ ] **Step 1: Write the failing test** `brand-name.test.ts`: `it("has no visible Althius in the English catalog")` (nenhum `msgid` de `locales/en/messages.po` contém "Althius"); `it("names the page and the app Althius")` (`index.html` não contém "Althius" e o `plugin.ts` contém `name: "Althius"` e `short_name: "Althius"`).
- [ ] **Step 2: Run** `pnpm exec vitest run apps/web/src/lib/brand-name.test.ts`. Expected: FAIL.
- [ ] **Step 3: Classify and edit.** Listar com `grep -rIn "Althius"` em `apps/web/src` e `apps/api/src` (sem testes e sem `locales`); para cada ocorrência decidir **visível** (texto na tela, título, e-mail, manifesto) ou **não visível** (import, caminho, variável de ambiente, comentário); trocar as visíveis para "Althius"; anotar no registro as não visíveis mantidas. Em e-mails, ajustar também os testes que fixem o texto.
- [ ] **Step 4: Rename in the catalogs.** Script que, para cada um dos 14 `.po`, troca "Althius" por "Althius" em `msgid` e `msgstr`, grava com `foldLength: 0`; depois `pnpm --filter @althius/web intl:extract` e `intl:compile`. Expected: o `extract` não acusa mensagens novas nem removidas além das renomeadas, e o git mostra só linhas com a palavra trocada.
- [ ] **Step 5: Run** `pnpm exec vitest run apps/web/src/lib/brand-name.test.ts apps/web/src/lib/i18n-catalog.test.ts apps/web/src/lib/ui-locale.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `git add apps/web apps/api && git commit -m "Name the product Althius in every visible string"`.

---

### Task 5: Nomes técnicos visíveis no navegador

**Files:**
- Modify: classes de CSS `althius-*` (50 nomes, cerca de 182 ocorrências) em `apps/web/src`, `packages/ui-web/src` (incluindo `.css`), `packages/chat-ui/src` e `packages/ui-tokens/src`; atributos `data-althius-*`; chaves salvas `althius.*` (por exemplo `althius.uiAppearance`, `althius.uiLocale`, `althius.showToolActivity`, `althius.composerDraft.`); cabeçalhos `x-althius-space-id` e `x-althius-client-ip` (cliente e servidor); `apps/web/public/theme.js`; testes e fixtures que citem esses nomes (`apps/web/e2e`, `packages/testkit`)
- Create: `apps/web/src/lib/brand-identifiers.test.ts`

**Interfaces:**
- Produces: `UI_APPEARANCE_STORAGE_KEY === "althius.uiAppearance"`; todas as chaves, classes, atributos e cabeçalhos com o prefixo `althius`.

- [ ] **Step 1: Write the failing test** `brand-identifiers.test.ts`: lê os arquivos de código (não de teste) de `apps/web/src`, `apps/web/public`, `packages/ui-web/src`, `packages/chat-ui/src`, `packages/ui-tokens/src`, `packages/core/src` e `apps/api/src`, e `it("leaves no althius name that the browser shows")` espera zero ocorrências de `althius-` em classe ou atributo, de `"althius.` em chave, de `x-althius` e de `data-althius`, ignorando linhas com `@althius/` e `ALTHIUS_`. Mais `it("keeps the stored appearance key under the new name")` (`UI_APPEARANCE_STORAGE_KEY === "althius.uiAppearance"`).
- [ ] **Step 2: Run** `pnpm exec vitest run apps/web/src/lib/brand-identifiers.test.ts`. Expected: FAIL com a lista dos nomes encontrados.
- [ ] **Step 3: Implement** a troca mecânica por busca e substituição dos prefixos (`althius-` para `althius-`, `althius.` para `althius.`, `x-althius-` para `x-althius-`, `data-althius-` para `data-althius-`), nos dois lados de cada contrato (CSS e componente, cabeçalho no cliente e no servidor, chave na escrita e na leitura), sem tocar em `@althius/` nem em `ALTHIUS_`. Registrar que as preferências salvas voltam ao padrão uma vez (não há usuários ainda).
- [ ] **Step 4: Run** o teste novo, `pnpm exec vitest run packages/ui-tokens packages/ui-web apps/web/src/lib`, e `pnpm --filter @althius/web --filter @althius/api --filter @althius/ui-web check`. Expected: PASS e sem erro de tipo.
- [ ] **Step 5: Commit** `git add -A apps packages && git commit -m "Rename the browser-visible technical names to Althius"`.

---

### Task 6: Verificação final

- [ ] **Step 1:** `pnpm --filter @althius/ui-tokens --filter @althius/ui-web --filter @althius/core --filter @althius/web --filter @althius/api check`. Expected: sem erro de tipo.
- [ ] **Step 2:** `pnpm exec biome check` nos arquivos alterados. Expected: sem erros.
- [ ] **Step 3:** `pnpm exec vitest run packages/ui-tokens packages/ui-web packages/chat-ui apps/web/src/lib apps/api/src`; falhas que já existem no Windows (symlink, `python3`, caminhos) vão para o registro, com o nome do arquivo.
- [ ] **Step 4:** Reiniciar o stack (`pnpm dev`) e conferir `GET /internal/health` 200.
- [ ] **Step 5:** Listar ao Kauê o que conferir no navegador: título da aba e ícone (sem ponto no pequeno), tela de entrada com o logo, cores e fonte nos dois temas, barra lateral escura, e **inspecionar um elemento** para ver que não há `althius` em classe, atributo, chave salva (aba Application) nem cabeçalho (aba Network). Sem push.
