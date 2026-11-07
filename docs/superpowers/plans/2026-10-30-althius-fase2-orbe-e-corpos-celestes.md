# Althius, fase 2: Orbe e corpos celestes — Plano de Implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (inline, como na fase 1) ou superpowers:subagent-driven-development. Os passos usam caixas `- [ ]`.

**Meta:** trocar o fantasminha pelo Orbe (um alien recolorável) e os 16 personagens de "Original" por 8 corpos celestes com olhinhos, em que só a cor muda.

**Arquitetura:** os identificadores gravados (`organic`, `althius`, `#COR::shape_N`) não mudam, então não há migração nem contrato novo; só o desenho muda. Um catálogo de 8 corpos em `@althius/core` diz qual corpo cada bot mostra (pelo índice `shape_N` ou pelo id do bot); um componente novo em `@althius/ui-web` os desenha. O Orbe reaproveita o motor do fantasminha (gradientes, olhos e mãos animados): muda a silhueta, a posição dos olhos e ganha duas antenas.

**Stack:** React 19, SVG puro, Vitest com jsdom, Lingui, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-frontend-design.md`, seção 7 (revisada em 2026-10-30).

## Decisões que tomei e o Kauê pode corrigir

- **Orbe é um alien** (o Kauê disse "pode ser um alien, sei lá"): o corpo recebe a cor escolhida, o que um astronauta de traje branco não permitiria.
- **Os corpos celestes substituem "Original"**, não ficam ao lado. A grade passa de 16 itens para **8**, numa fileira.
- **Os 8 corpos:** sol, lua, planeta azul de oceanos, planeta com anel, gigante listrado, planeta gelado, cometa e estrela.
- **Abas do estúdio:** "Planets" e "Orbe" (traduzidas). O nome visível "Althius" que a fase 1 pôs na aba some.
- **O mobile não muda** (não vai ser publicado): ele continua com os desenhos antigos, que continuam existindo em `@althius/core`.
- **O Orbe não ganha lugares novos** (estados vazios, carregamento, onboarding). Só substitui o fantasminha onde ele já aparece.

## Restrições globais

- Cores só por tokens e pela paleta de bots; nenhum hex novo de produto (AGENTS.md). Tons de apoio saem de `logoAvatarPaint(cor)`.
- Texto novo mínimo: só os dois nomes de aba, sempre por `<Trans>` e catálogo (pt-BR traduzido).
- Movimento respeita `prefers-reduced-motion` e some em tamanhos menores que 24 px, como o fantasminha.
- Testes determinísticos e sem rede. Sem push. Um commit por tarefa.

## Foco da revisão

- Bot antigo com `#COR::shape_5` ou `shape_7` continua mostrando um corpo, sem erro. Teste na Tarefa 3.
- Bot antigo da família "coração" (6), que novos bots não recebem mais, mostra um corpo válido. Tarefa 1.
- Avatar por imagem não muda. Tarefa 3.
- Olhos legíveis nas 11 cores da paleta, inclusive branco e amarelo. Tarefas 2 e 4.
- Sem movimento com `prefers-reduced-motion`. Tarefa 2.

---

### Task 1: Catálogo de corpos celestes (`@althius/core`)

**Arquivos:**
- Criar: `packages/core/src/celestial-bodies.ts`, `packages/core/src/celestial-bodies.test.ts`
- Modificar: `packages/core/src/index.ts` (exportar)

**Interfaces:**
- Produz: `CELESTIAL_BODY_KEYS` (tupla de 8 chaves, na ordem acima), `type CelestialBodyKey`, `celestialBodyForShape(shapeIndex: number): CelestialBodyKey` e `celestialBodyForIdentity(identity: string): CelestialBodyKey`.

- [ ] **Passo 1: teste que falha** em `celestial-bodies.test.ts`: `it("has eight distinct bodies")`; `it("maps a shape index to a body and wraps past eight")`; `it("gives a bot the same body every time")`; `it("gives eight distinct bots eight distinct bodies")` (use `organicAvatarSampleIdentity` das 8 famílias de `ORGANIC_AVATAR_LOOKS`); `it("covers the old heart family with a real body")` (família 6 devolve uma chave de `CELESTIAL_BODY_KEYS`); `it("keeps as many bodies as organic looks")` (`ORGANIC_AVATAR_LOOKS.length === CELESTIAL_BODY_KEYS.length`).
- [ ] **Passo 2:** `pnpm exec vitest run packages/core/src/celestial-bodies.test.ts`. Esperado: FALHA (módulo inexistente).
- [ ] **Passo 3: implementar** as funções acima. `celestialBodyForIdentity` usa `organicAvatarFamily` e `organicAvatarLook` e procura o look em `ORGANIC_AVATAR_LOOKS`; achando nada (família 6), usa o corpo 0.
- [ ] **Passo 4:** rodar o teste e `pnpm --filter @althius/core check`. Esperado: PASSA e sem erro de tipo.
- [ ] **Passo 5: commit** `git add packages/core && git commit -m "Add the celestial body catalog"`.

### Task 2: Componente `CelestialBody` (`@althius/ui-web`)

**Arquivos:**
- Criar: `packages/ui-web/src/celestial-body.tsx`, `packages/ui-web/src/celestial-body.test.tsx`
- Modificar: `packages/ui-web/src/index.ts`

**Interfaces:**
- Consome: `CelestialBodyKey`, `logoAvatarPaint` de `@althius/core`; `botEyeColor`, `tokens` de `@althius/ui-tokens`.
- Produz: `CelestialBody({ body, color, size, working, className }: { body: CelestialBodyKey; color: string; size: number; working?: boolean; className?: string })`, SVG decorativo (`aria-hidden`) numa caixa 100×100.

- [ ] **Passo 1: teste que falha**: `it.each(CELESTIAL_BODY_KEYS)("draws %s with two eyes and the chosen color")` (dois olhos; o corpo usa gradiente feito de `logoAvatarPaint(cor)`; nenhum hex literal no HTML além dos que vêm da cor passada e dos tokens); `it("gives every body its own silhouette")` (os 8 desenhos têm marcação diferente); `it("keeps eyes readable on every bot color")` (para cada cor de `BOT_AVATAR_COLORS`, a tinta dos olhos tem contraste de pelo menos 3,5:1 com a cor do corpo, como o `LogoAvatar` já exige); `it("marks working with a glow and no motion under reduced motion")` (`data-working`; sem classe de movimento quando `prefers-reduced-motion`).
- [ ] **Passo 2:** `pnpm exec vitest run packages/ui-web/src/celestial-body.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3: implementar** os 8 desenhos em SVG (corpo gordo e fosco, brilho suave em cima, sombra de contato, detalhes como anel, faixas, crateras, cauda e raios em tons claros e escuros da mesma cor; olhos como no `OrganicAvatar` de hoje, mas redondos). Flutuação lenta por CSS em `logo-avatar.css`, desligada em movimento reduzido e abaixo de 24 px.
- [ ] **Passo 4:** conferir **no navegador** os 8 corpos em 3 cores e 3 tamanhos (32, 64, 128) pela página de fixture `apps/web/e2e/fixtures/logo-avatars.html`; ajustar o desenho até ficar legível em 32 px.
- [ ] **Passo 5:** rodar o teste. Esperado: PASSA.
- [ ] **Passo 6: commit** `git add packages/ui-web && git commit -m "Draw the celestial bodies"`.

### Task 3: Ligar os corpos ao avatar do bot

**Arquivos:**
- Modificar: `packages/ui-web/src/bot-avatar.tsx` (o conjunto `organic` passa a desenhar `CelestialBody`; `BotShapePreview` idem), `packages/ui-web/src/styles.css` e `logo-avatar.css` (remover o CSS do corpo orgânico que morfa), testes de avatar em `packages/ui-web/src` e `apps/web/src/lib/logo-avatar-render.test.tsx`

**Interfaces:**
- Consome: `celestialBodyForShape`, `celestialBodyForIdentity`, `CelestialBody`.

- [ ] **Passo 1: testes que falham** em `bot-avatar.test.tsx`: `it("draws the body a shape index names")` (`#3B82F6::shape_2` mostra o corpo 2); `it("draws a body for a color-only bot from its id")` (e o mesmo corpo na próxima renderização); `it("still draws a body for a saved shape beyond the catalog")` (`shape_7`); `it("leaves image avatars alone")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** a troca em `BotAvatar` e `BotShapePreview`; apagar `OrganicAvatar`, o `animate` de forma e o CSS morto que só ele usava. Os desenhos antigos em `@althius/core` ficam porque o mobile os usa.
- [ ] **Passo 4:** `pnpm exec vitest run packages/ui-web apps/web/src/lib` e `pnpm --filter @althius/ui-web --filter @althius/web check`. Esperado: PASSA, ajustando os testes que fixavam o corpo orgânico.
- [ ] **Passo 5: commit** `git add packages apps/web && git commit -m "Show celestial bodies for bot avatars"`.

### Task 4: Estúdio de avatar

**Arquivos:**
- Modificar: `apps/web/src/pages/shell/avatar-studio-popover.tsx`, `apps/web/src/pages/shell/create-bot-dialog.tsx`, `apps/web/src/pages/shell/avatar-studio-popover.test.tsx`, `apps/web/src/pages/shell/create-bot-dialog.test.tsx`, `apps/web/e2e/avatar-studio.spec.ts`, catálogos `apps/web/src/locales/*/messages.po`

**Interfaces:**
- Consome: `BotShapePreview`, `CELESTIAL_BODY_KEYS`.

- [ ] **Passo 1: testes que falham**: `it("offers eight bodies in one row")` (oito botões de forma, nenhum além disso); `it("names the tabs Planets and Orbe")`; `it("saves the chosen body as a shape and keeps the color")` (`#COR::shape_N`); `it("keeps the color when the body changes")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA.
- [ ] **Passo 3: implementar** a grade única de 8 corpos (cada botão grava `${cor}::shape_${i}`), os rótulos das abas, e a mesma grade no diálogo de criar bot (sem escolha, o corpo vem do id). Remover a segunda fileira e o seletor de "organic identities". Rodar `pnpm --filter @althius/web intl:extract` e `intl:compile`; pt-BR: "Planets" vira "Planetas" e "Orbe" fica "Orbe".
- [ ] **Passo 4:** `pnpm exec vitest run apps/web/src/pages/shell apps/web/src/lib/i18n-catalog.test.ts apps/web/src/lib/brand-name.test.ts`. Esperado: PASSA. O E2E só é atualizado, não rodado (regra do AGENTS.md).
- [ ] **Passo 5: commit** `git add apps/web && git commit -m "Offer the celestial bodies in Avatar Studio"`.

### Task 5: Orbe, o alien, no lugar do fantasminha

**Arquivos:**
- Modificar: `packages/core/src/logo-avatar-art.ts` (silhueta, mãos, antenas), `packages/ui-web/src/logo-avatar-body.tsx` (desenhar as antenas), `packages/ui-web/src/logo-avatar.tsx` (olhos maiores e inclinados), `packages/core/src/logo-avatar-art.test.ts`, `packages/ui-web/src/logo-avatar.test.tsx`, `apps/mobile/lib/bot-avatar-render.test.tsx` (só se fixar a geometria)

**Interfaces:**
- Produz: constantes novas `LOGO_ANTENNA_PATHS` e `LOGO_EYE` (centro, raio e inclinação) em `@althius/core`; `LOGO_BODY_PATH`, `LOGO_LEFT_HAND_PATH` e `LOGO_RIGHT_HAND_PATH` com os mesmos nomes e a mesma caixa 100×110, para o motor de animação não mudar.

- [ ] **Passo 1: testes que falham**: no teste da arte, `it("keeps the body outline smooth")` continua valendo para a silhueta nova; novos `it("draws two antennas above the head")` (dois caminhos acima de y=14 e dentro da caixa) e `it("keeps the hands where the motion tracks expect them")` (as âncoras das mãos não mudam); em `logo-avatar.test.tsx`, `it("renders the bulbs in the chosen color")` e `it("keeps the eyes where the blink rotates around them")`.
- [ ] **Passo 2:** rodar. Esperado: FALHA nos três novos.
- [ ] **Passo 3: implementar** a silhueta de alien (cabeça em cúpula baixa o bastante para caberem as antenas, corpo curto, mesmas mãos), as antenas com bulbo e os olhos grandes e inclinados; manter `transformOrigin` do piscar no centro de cada olho.
- [ ] **Passo 4:** conferir **no navegador**, nas 11 cores, parado, trabalhando e com erro, pela fixture `logo-avatars.html`; ajustar até o Orbe ficar simpático em 38 px.
- [ ] **Passo 5:** `pnpm exec vitest run packages/core packages/ui-web apps/web/src/lib apps/mobile/lib/bot-avatar-render.test.tsx`. Esperado: PASSA. As falhas antigas do Windows em `packages/core/src/node` ficam fora, com o nome registrado.
- [ ] **Passo 6: commit** `git add packages apps && git commit -m "Replace the ghost with Orbe"`.

### Task 6: Verificação final

- [ ] **Passo 1:** `pnpm --filter @althius/core --filter @althius/ui-web --filter @althius/web --filter @althius/api check` e `pnpm exec biome check` nos arquivos alterados.
- [ ] **Passo 2:** `pnpm exec vitest run packages/core packages/ui-web apps/web/src`. Falhas que já existem no Windows vão para o registro com o nome do arquivo.
- [ ] **Passo 3:** com o stack no ar, listar ao Kauê o que conferir: criar um bot e ver as duas abas, a troca de corpo e de cor, o Orbe em cada cor, um bot que já existia, e o tema claro e o escuro. Sem push.
