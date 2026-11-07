# Catálogo curado de conectores Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar no app só conectores de receita (99 do Composio e 12 plugins), organizados nas mesmas categorias, com textos em português do Brasil.

**Architecture:** Uma tabela de dados única em `packages/core` (conectores do Composio e plugins que ficam, cada um com categoria e descrição em português) alimenta três pontos: o catálogo do Composio no adaptador (filtra e decora), a regra de visibilidade dos plugins e uma função pura que agrupa plugins e apps por categoria para a tela. A tradução completa o catálogo `pt-BR` do Lingui.

**Tech Stack:** TypeScript, Zod (`@althius/contracts`), Vitest, React com Lingui (`apps/web`), pnpm.

**Spec:** `docs/superpowers/specs/2026-10-30-althius-conectores-proposta.md` (partes A, A2, C e D) e `docs/superpowers/specs/2026-10-30-althius-visao-geral-design.md`.

## Global Constraints

- **Não commitar.** O `origin` é o repositório público do Althius e o Kauê não pediu commit; deixar tudo na árvore de trabalho. Nunca versionar `.env`.
- **Nada é apagado:** plugins ficam só sem listagem; quem já instalou continua usando. Conexões já feitas de apps fora da lista continuam visíveis e reconectáveis.
- Lista do Composio: **99 slugs**: os 89 da proposta, menos `tiktok` (fica o plugin `tiktok-for-business`), mais 11: `dataforseo`, `moz`, `ahrefs_mcp`, `semrush_mcp`, `peec_ai_mcp`, `framer`, `contentful`, `sanity`, `hashnode`, `typefully`, `reddit`. O slug `unipile` não entra.
- Plugins que ficam, **12** (nomes exatos do registro): `profound`, `juicebox`, `amplemarket`, `outreach`, `highlevel`, `similarweb`, `meltwater`, `pitchbook`, `circleback`, `tiktok-for-business`, `guru`, `ringcentral-phone`.
- Categorias: só as 10 existentes em `PLUGIN_CATEGORIES` (`productivity`, `communication`, `sales`, `marketing`, `finance`, `people`, `design`, `code`, `data`, `ops`). Nenhuma nova.
- Descrições: português do Brasil, até 100 caracteres, sem adjetivo de marketing; o nome exibido continua sendo o do Composio.
- Convenções do repo (`AGENTS.md`): `import type` no topo, sem import de tipo inline; sem variável de ambiente nova; vendors só em adaptadores; testes offline.
- Tokens de UI e componentes existentes: reutilizar `renderCatalogTile` e `renderPluginRow`; sem cor nem hex novos.

## Review Focus

1. Slug do Composio em caixa diferente (`GMAIL` ou `Gmail`): o casamento com a lista precisa ignorar caixa.
2. Conta que já conectou um app fora da lista (por exemplo um app antigo): continua listado como conectado e pode reconectar.
3. Composio fora do ar ou diretório vazio: o erro continua subindo como hoje; lista vazia mostra a mensagem existente de catálogo vazio, não uma tela quebrada.
4. Nome de plugin com caixa ou separador diferente (`TikTok-For-Business`): a regra de visibilidade normaliza; nunca deixa vazar um plugin escondido por diferença de escrita.
5. Texto em português que perde um marcador do Lingui (`{0}`, `<0>`, plural ICU): o teste de catálogo existente precisa continuar passando.

---

### Task 1: Dados curados e regras puras (núcleo)

**Files:**
- Create: `packages/core/src/connector-curation.ts`
- Create: `packages/core/src/connector-curation.test.ts`
- Modify: `packages/core/src/index.ts` (exportar `./connector-curation.js`)

**Interfaces:**
- Produces:
  - `type CuratedConnector = { slug: string; category: PluginCategory; description: string }`
  - `const CURATED_COMPOSIO_CONNECTORS: readonly CuratedConnector[]` (99 itens)
  - `function curatedConnector(slug: string): CuratedConnector | undefined` (ignora caixa e espaços)
  - `type CuratedPlugin = { name: string; category: PluginCategory; description: string }`
  - `const CURATED_PLUGINS: readonly CuratedPlugin[]` (12 itens)
  - `function curatedPlugin(entry: Pick<PluginMarketplaceEntry, "name">): CuratedPlugin | undefined`
  - `function isPluginVisible(entry: Pick<PluginMarketplaceEntry, "name">): boolean`

- [ ] **Step 1: Write the failing tests** em `connector-curation.test.ts`:
  - `it("lists exactly 99 unique lower-case Composio slugs")`: `CURATED_COMPOSIO_CONNECTORS.length === 99`, slugs únicos e iguais a `slug.toLowerCase()`.
  - `it("includes the spec's additions and leaves out unipile and tiktok")`: contém `dataforseo`, `peec_ai_mcp`, `reddit`, `googleads`, `metaads`; não contém `unipile` nem `tiktok`.
  - `it("gives every entry a valid category and a short Portuguese description")`: categoria em `PLUGIN_CATEGORIES`, descrição não vazia com no máximo 100 caracteres.
  - `it("pins a few categories")`: `gmail` é `communication`, `hubspot` é `sales`, `googleads` é `marketing`, `stripe` é `finance`, `github` é `code`.
  - `it("matches slugs ignoring case")`: `curatedConnector("GMAIL")?.slug === "gmail"` e `curatedConnector("naoexiste")` é `undefined`.
  - `it("keeps exactly the 12 revenue plugins visible")`: o conjunto de `CURATED_PLUGINS.map(p => p.name)` é igual aos 12 nomes das Global Constraints.
  - `it("hides everything else, normalizing the name")`: `isPluginVisible({ name: "TikTok-For-Business" })` é verdadeiro; `github`, `gmail`, `x-ads` e `superpowers` são falsos.

- [ ] **Step 2: Run** `pnpm exec vitest run packages/core/src/connector-curation.test.ts`. Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implement** o módulo com as tabelas. Categorias por grupo, para os 99 slugs:
  - `sales`: hubspot, salesforce, pipedrive, zoho, zoho_bigin, close, attio, copper, freshsales, kommo, apollo, clay, hunter, zoominfo, lusha, lemlist, instantly, smartlead, phantombuster, getprospect, crunchbase, gong, aircall, dialpad, docusign, pandadoc.
  - `communication`: gmail, outlook, whatsapp, instagram, linkedin, telegram, slack, microsoft_teams, zoom, googlemeet, intercom.
  - `marketing`: semrush, ahrefs, ahrefs_mcp, semrush_mcp, moz, peec_ai_mcp, adyntel, googleads, metaads, facebook, linkedin_ads, twitter, youtube, reddit, mailchimp, klaviyo, active_campaign, brevo, sendgrid, customerio, mailerlite, resend, rd_station_marketing, hashnode, typefully, wordpress_com, webflow, wix, contentful, sanity, shopify.
  - `data`: apify, exa, firecrawl, serpapi, builtwith, similarweb_digitalrank_api, dataforseo, google_analytics, google_search_console, mixpanel, posthog, amplitude.
  - `productivity`: googlecalendar, googletasks, calendly, cal, fireflies, googledocs, googlesheets, googledrive, googleslides, notion, airtable, monday.
  - `finance`: stripe, quickbooks. `design`: canva, framer. `code`: github, vercel, cloudflare.
  Conferir que a soma é 99; se não for, corrigir a tabela, não o teste. Descrições escritas pelo implementador (uma frase curta por item). Os 12 plugins: `juicebox`, `amplemarket`, `outreach` e `highlevel` em `sales`; `profound`, `similarweb`, `meltwater` e `tiktok-for-business` em `marketing`; `pitchbook` em `data`; `circleback` e `guru` em `productivity`; `ringcentral-phone` em `communication`. Normalizar nomes com minúsculas e sem separadores.

- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.

---

### Task 2: Catálogo do Composio filtrado e decorado (adaptador)

**Files:**
- Modify: `packages/contracts/src/domain.ts` (`ConnectionCatalogItemSchema`, linha 755)
- Modify: `packages/adapters/src/composio-connector.ts` (`catalog`, linha 470, e `begin`, linha 613)
- Test: `packages/adapters/src/composio-connector.test.ts`

**Interfaces:**
- Consumes: `curatedConnector`, `CuratedConnector` da Task 1.
- Produces: `ConnectionCatalogItem` ganha `category?: string | null` e `description?: string | null`; `ComposioConnector.catalog(context, query)` devolve só itens curados ou já conectados, com `category` e `description` preenchidos quando curados e `null` caso contrário.

- [ ] **Step 1: Write the failing tests** em `composio-connector.test.ts`, no estilo dos testes de catálogo existentes (diretório falso via `composioToolkitDirectory`):
  - `it("lists only curated toolkits and decorates them")`: diretório com `gmail`, `unipile` e `zzz_tool`; o resultado tem só `gmail`, com `category === "communication"` e descrição em português não vazia.
  - `it("keeps a connected toolkit that is not curated")`: `zzz_tool` conectado aparece com `connected: true` e `category === null`.
  - `it("matches directory slugs in any case")`: entrada `GMAIL` no diretório aparece como curada.
  - `it("refuses to begin a connection for a toolkit outside the catalog")`: `begin({ provider: "zzz_tool", ... })` rejeita com mensagem que contém "not available"; `begin({ provider: "gmail", ... })` segue o caminho existente.
  - `it("lets a connected non-curated toolkit reconnect")`: `begin` para `zzz_tool` já conectado não rejeita pelo filtro.

- [ ] **Step 2: Run** `pnpm exec vitest run packages/adapters/src/composio-connector.test.ts -t "curated|catalog"`. Expected: FAIL.

- [ ] **Step 3: Implement** (a) os dois campos opcionais em `ConnectionCatalogItemSchema` (`z.string().nullable().optional()`); (b) em `catalog()`, depois de `mergeCatalogWithConnected`, manter itens com `connected` ou `curatedConnector(slug)` e acrescentar `category` e `description` (ou `null`); (c) em `begin()`, antes de `session.authorize`, recusar com `Error("This app is not available in the catalog.")` quando o slug não é curado e não está em `listConnectedSlugs(context.userId)`. O diretório em cache continua completo; o filtro é feito na leitura.

- [ ] **Step 4: Run** o arquivo inteiro `composio-connector.test.ts` e `composio-catalog-cache.test.ts`. Expected: PASS (ajustar expectativas antigas que esperavam o diretório inteiro, só se forem exatamente essas).

---

### Task 3: Agrupamento por categoria e visibilidade na tela (núcleo)

**Files:**
- Create: `packages/core/src/integration-sections.ts`
- Create: `packages/core/src/integration-sections.test.ts`
- Modify: `packages/core/src/plugin-catalog.ts` (`RECOMMENDED`, linha 154)
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `PLUGIN_CATEGORIES`, `OTHER_PLUGINS`, `PluginCategory` de `plugin-catalog.ts`; `isPluginVisible` da Task 1; `ConnectionCatalogItem` e `PluginMarketplaceEntry` de `@althius/contracts`.
- Produces:
  - `type IntegrationTile = { kind: "plugin"; entry: PluginMarketplaceEntry } | { kind: "app"; item: ConnectionCatalogItem }`
  - `type IntegrationSection = { category: PluginCategory | typeof OTHER_PLUGINS; tiles: IntegrationTile[] }`
  - `function groupIntegrationsByCategory(input: { plugins: readonly PluginMarketplaceEntry[]; apps: readonly ConnectionCatalogItem[]; fallbackCategory?: (item: ConnectionCatalogItem) => PluginCategory | null }): IntegrationSection[]`

- [ ] **Step 1: Write the failing tests** em `integration-sections.test.ts`:
  - `it("puts apps and plugins of the same category in one section")`.
  - `it("orders sections like PLUGIN_CATEGORIES and drops empty ones")`.
  - `it("uses the app's own category, then the fallback, then 'other'")`.
  - `it("ignores an unknown category string from the server")` (cai em `other`).
  - `it("lists apps before plugins inside a section, each sorted by name")`.
  E um teste em `plugin-catalog.test.ts`: `it("recommends revenue brands first")` com `hubspot`, `salesforce`, `attio`, `outreach`, `profound` entre os recomendados e `github`, `vercel`, `datadog` fora.

- [ ] **Step 2: Run** `pnpm exec vitest run packages/core/src/integration-sections.test.ts packages/core/src/plugin-catalog.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `groupIntegrationsByCategory` (função pura, sem React) e trocar `RECOMMENDED` por uma lista de receita: `hubspot, salesforce, attio, gong, clay, outreach, amplemarket, highlevel, profound, intercom, docusign, zoom, calcom` (nomes de plugin, na ordem). Atualizar qualquer teste existente que fixe a lista antiga.

- [ ] **Step 4: Run** os mesmos testes e `pnpm exec vitest run packages/core`. Expected: PASS.

---

### Task 4: Ligar na tela de Integrações (web)

**Files:**
- Modify: `apps/web/src/pages/PluginsOverlay.tsx` (memo de plugins, linhas 307-318; `renderPluginSections`, linhas 894-987; bloco "More apps", linhas 1743-1757; chips de categoria, linhas 1577-1612)

**Interfaces:**
- Consumes: `groupIntegrationsByCategory`, `isPluginVisible`, `IntegrationSection`, `IntegrationTile` do núcleo; `renderCatalogTile(item, name, logo)` e `renderPluginRow(entry)` já existentes.

- [ ] **Step 1: Apply visibility.** No memo que monta `plugins`, só inserir em `listed` quando `entry.hasConnector && isPluginVisible(entry)`; manter o cálculo de `pluginForApp` com todas as entradas (as habilidades emprestadas aos apps continuam). Aplicar `isPluginVisible` também ao filtro de `recommended`.
- [ ] **Step 2: Build sections.** Em `renderPluginSections`, trocar a lista de seções por `groupIntegrationsByCategory({ plugins, apps: catalog, fallbackCategory: (item) => pluginForApp.get(catalogItemKey(item))?.category ?? null })`; cada tile `app` usa `renderCatalogTile(item, item.name, item.logo)` e cada `plugin` usa `renderPluginRow(entry)`. A seção "Mais" usa o rótulo atual `t\`More\``.
- [ ] **Step 3: Remove the flat grid.** Tirar o título "More apps" e a grade de `rendered` quando `showFeatured`; manter o botão "Show more" apenas se ainda houver apps sem categoria paginados. A busca (`!showFeatured`) continua como hoje.
- [ ] **Step 4: Category chips.** Calcular `categories` a partir das seções não vazias, não só dos plugins.
- [ ] **Step 5: Verify** `pnpm --filter @althius/web exec tsc --noEmit` (ou o script `check` do pacote) e `pnpm exec vitest run apps/web`. Expected: sem erros de tipo e sem testes quebrados.
- [ ] **Step 6: Manual check** (o Kauê, na própria conta): recarregar a tela de Integrações; ver Gmail em Comunicação, HubSpot em Vendas e CRM, nenhum "More apps", nenhum plugin duplicado, Profound em Marketing e Unipile ausente.

---

### Task 5: Tradução pt-BR e idioma padrão (web)

**Files:**
- Modify: `apps/web/src/locales/pt-BR/messages.po` (488 entradas com `msgstr ""`)
- Modify: `.env` local, linha `VITE_DEFAULT_UI_LOCALE=pt-BR` (arquivo ignorado pelo git)
- Scratch (fora do repo, em `$TEMP`): `dump-untranslated.cjs`, `apply-translations.cjs`

**Interfaces:**
- Consumes: `pnpm --filter @althius/web intl:extract` e `intl:compile`; teste `apps/web/src/lib/i18n-catalog.test.ts`.

- [ ] **Step 1: Sync.** Rodar `pnpm --filter @althius/web intl:extract` e anotar quantos `msgstr` vazios existem em `pt-BR` (esperado em torno de 488; se mudou, usar o número real).
- [ ] **Step 2: Dump.** Gerar um JSON `{ msgid: "" }` só com as entradas vazias, ignorando o cabeçalho (`msgid ""`).
- [ ] **Step 3: Translate in batches** de cerca de 120 entradas, escrevendo o JSON `{ msgid: "tradução" }`: português do Brasil, tom curto e direto, mesmos marcadores (`{0}`, `<0>`, formas plurais ICU com `one` e `other`), sem traduzir nomes de produto (Althius, MCP, OpenAPI, GraphQL, Composio) nem comandos.
- [ ] **Step 4: Apply.** Script que preenche só os `msgstr` vazios, preservando comentários e referências.
- [ ] **Step 5: Verify** `pnpm exec vitest run apps/web/src/lib/i18n-catalog.test.ts apps/web/src/lib/ui-locale.test.ts` e `pnpm --filter @althius/web intl:compile`. Expected: PASS e `msgstr` vazios em `pt-BR` igual a 0.
- [ ] **Step 6: Default locale.** Confirmar em `apps/web/src/lib/ui-locale.ts` como `VITE_DEFAULT_UI_LOCALE` é lido (variável do Vite) e definir `pt-BR` no `.env` local; reiniciar o stack e conferir `lang` da interface.

---

### Task 6: Verificação final e documentos

**Files:**
- Modify: `docs/superpowers/specs/2026-10-30-althius-conectores-proposta.md` (contagem 99 e a decisão do TikTok)

- [ ] **Step 1:** `pnpm exec vitest run packages/core packages/adapters/src/composio-connector.test.ts packages/adapters/src/composio-catalog-cache.test.ts apps/web/src/lib`. Expected: tudo verde.
- [ ] **Step 2:** typecheck dos pacotes tocados (`core`, `contracts`, `adapters`, `web`) e `pnpm exec biome check` nos arquivos alterados. Expected: sem erros.
- [ ] **Step 3:** Reiniciar o stack com `pnpm dev` (parar os processos node do repo antes) e conferir `GET /internal/health` 200.
- [ ] **Step 4:** Atualizar o documento da proposta: lista final de **99** (TikTok fica no plugin) e marcar as partes A, A2, C e D como implementadas, citando o que não foi testado no navegador.
- [ ] **Step 5:** Não commitar. Listar ao Kauê os arquivos alterados (`git status --short`) e o que depende dele (conferir a tela de Integrações e conectar de novo o que ele quiser).
