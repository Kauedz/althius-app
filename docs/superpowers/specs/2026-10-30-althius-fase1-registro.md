# Althius, fase 1 (identidade): registro de decisões

Decisões tomadas durante a execução do plano `docs/superpowers/plans/2026-10-30-althius-fase1-identidade.md`, com o custo se estiverem erradas, e o que ficou adiado. Texto do registro de execução, sem edição.

## Decisões

- Setup: Ruling: executar no checkout atual (main), sem worktree, com um commit local por tarefa e sem push — o Kauê pediu "nativo" e aprovou o plano; .env e node_modules só existem aqui — custo se errado: nenhum envio externo; commits locais podem ser revertidos.
- Task 1: Ruling: a paleta Althius entra nas overrides da web (webDarkOverrides/webLightOverrides, que geram o tokens.css) e as paletas base de celular (darkTokens/lightTokens) ficam intactas — um teste existente trava a paleta de celular como inalterada, não há app de celular, e a web só lê as overrides — custo se errado: a paleta de celular continua com as cores antigas e ninguém a usa. Ruling: o padrão de aparência (normalizeAppearancePreference) passa de system para dark, e public/theme.js acompanha (padrão e theme-color), porque o manual define o fundo padrão do digital como grafite — custo se errado: quem não escolheu tema deixa de seguir o do sistema.
- Task 1: Ruling: o index.html (theme-color) foi atualizado para o fundo escuro novo porque o teste index-html-theme.test.ts amarra o HTML e o theme.js aos tokens da web — custo se errado: a barra do navegador mostraria a cor antiga antes do app carregar.
- Task 2: Ruling: pnpm add rewrote the lockfile (react 19.2.3->19.2.8, typescript 7.0.2, expo, radix) — kept only the 16 lines for the two fontsource packages, applied by script to HEAD's lockfile, then pnpm install --frozen-lockfile --lockfile-only accepted it — cost if wrong: next full install may bump those packages anyway
- Task 2: Ruling: removed the macOS data-os / --font-weight-normal 420 machinery (theme.js, ui-web styles.css, web styles.css, two tests replaced by one) — Oswald has fixed weights 200-600 so 420 would resolve to Medium on Mac — cost if wrong: regular text looks lighter than before on Mac only
- Task 3: Ruling: symbol geometry measured from the prototype's althius-logo-osso-rosa.png (lambda polygon with counter, dot 75px at 0.3x), not from the prototype's thin provisional SVG path — the PNG is the manual's artwork and matches the 6x/5.1x/1.5x/0.3x/4x/3.2x grid — cost if wrong: redraw the path when the master vector arrives
- Task 3: Ruling: geometry lives in @althius/ui-tokens as ALTHIUS_MARK (with althius-mark.test.ts) so the logo component and export-brand share one source — brief put it in the component — cost if wrong: one import
- Task 3: Ruling: export-brand paints with webDarkTokens (background, foreground, primary) instead of literal hex — AGENTS.md forbids hardcoded product hex — cost if wrong: none, same values
- Task 3: Ruling: removed the unused Wordmark (two pink bars + 'Althius') from bot-avatar.tsx and index.ts, and AuthFrame now shows AlthiusLogo (there was no Auth header logo, the old mark lived in AuthFrame) — cost if wrong: restore from git
- Task 3: Ruling: wordmark uses Oswald 600 at natural widths (brief) so it is narrower than the reference artwork's wide geometric letters; LOGO_WIDTH 25.5 measured in the browser — cost if wrong: logo looks condensed until the master vector replaces it
- Task 3: Ruling: export-brand no longer writes apps/www, apps/mobile or apps/desktop assets (brief); their existing Althius-branded files stay until those apps are removed — cost if wrong: stale icons in apps that will not ship
- Task 4: Ruling: scope widened from apps/web + marketing-email to every user-visible string in apps/api, packages/auth (emails, TOTP issuer, passkey rpName), core (run-error, self-update), contracts, adapters (model/billing descriptions, Stripe product names, OAuth client_name, OpenRouter title, bot persona prompts) because Kaue's rule is that anything visible must say Althius — cost if wrong: extra renames to revert
- Task 4: Ruling: kept as Althius — identifiers (AlthiusDesktop* types, althiusDesktop), comments, PLUGIN_REGISTRY id (stored in submission ids), User-Agent/GitHub URLs, koffi/GraphQL names, internal Error messages, secrets-guard operator error, history-compaction labels, 'open the Althius desktop app' messages (no desktop app ships), mobile locale values — cost if wrong: a few internal names still say Althius
- Task 4: Ruling: run-error and openai-compatible-ui English messages are keys in the web catalogs AND 7 apps/mobile locale files, so the keys were renamed in all of them in one pass — cost if wrong: runs stored with the old message show untranslated English
- Task 4: Ruling: the Althius avatar-set tab label became Althius for now (set id stays althius); phase 2 replaces the tabs with Original/Espacial and hides the ghost set — cost if wrong: one wrong label until phase 2
- Task 4: Ruling: Welcome and AuthFrame show AlthiusLogo (h1 on Welcome so the heading keeps the product name) instead of just renaming text beside the old two-bar mark — cost if wrong: layout tweak
- Task 4: Ruling: Auth.test.tsx mock of @althius/ui-web gained AlthiusLogo — Task 3 broke it and only apps/web tests reveal it — cost if wrong: none
- Task 4: Ruling: pnpm install --frozen-lockfile resynced node_modules after the Task 2 lockfile revert; ui-web had linked react 19.2.8 against web's 19.2.3, which made ~300 apps/web tests fail with invalid hook call — cost if wrong: none, lockfile unchanged
- Task 5: Ruling: renamed by explicit token rules, not a blanket althius- replace, so server-side names (althius-bot-N sandbox hostnames, althius-export- temp dirs, althius-api) stay; the new brand-identifiers.test.ts is the net for the browser-facing dirs — cost if wrong: a missed class name shows in Inspect Element
- Task 5: Ruling: kept as althius — althius-mention: link scheme (stored in messages), althius-shared and althius-<space> (ids in the user's Honcho account), althius-desktop (Wuying SDK session label), window.althiusDesktop (Electron bridge), althiusScreen* postMessage fields (shared with sandbox images), __ALTHIUS_SW_* build placeholders, x-althius-bot-id/screen-id/screen-lease-id/preserve-screen/cancel-run-work and docker-sandbox's x-althius-space-id (API-to-supervisor contract), x-althius-desktop-stack-token, x-althius-local-settings-token, althius.clientIp (server context key), mobile SecureStore keys — cost if wrong: those names still read althius in tools
- Task 5: Ruling: scope also covered apps/mobile and apps/desktop (headers, probe param, data attributes), packages/testkit and docs/self-host-clients.md so client and server stay consistent; UI_APPEARANCE_STORAGE_KEY changes for mobile too through the shared constant — cost if wrong: none
- Task 5: Ruling: packages/contracts/src/server-headers.ts now reserves both x-althius- and x-althius- prefixes (supervisor headers still use the old one), with tests — cost if wrong: an operator could not configure a header with either prefix
- Task 5: Ruling: saved preferences (appearance, locale, drafts, density) reset once and old althius-shell-* caches are not purged — no users yet — cost if wrong: one-time reset for existing browsers
- Task 1 follow-up: Ruling: Kaue asked for a light sidebar in the light theme, reversing the earlier dark-in-both ruling — sidebar #ECECEC, text #131313, border #DADADA, selected item #FFFFFF, with a 4.5:1 test on the selected item too — cost if wrong: one token block
- Task 1 follow-up: Ruling: apps/desktop window backgroundColor (window-options.ts and main.ts) changed from #161616 to #131313 because window-options.test pins it to webDarkTokens.background — cost if wrong: none, desktop app does not ship
- Task 6: Ruling: step 3 ran packages/ui-tokens, ui-web, chat-ui, apps/web/src/lib and apps/api/src: 2600 passed, 2 files failed, both known and unrelated — apps/api router.test export.bot (symlink EPERM on Windows) and apps/api cli/secrets-infisical.test (30s timeout under load, passes alone) — cost if wrong: none
- Task 6: Ruling: task-done runs the clean subset (ui-tokens, ui-web, chat-ui, apps/web/src/lib) because the full step-3 set contains the two known Windows failures and task-done records nothing on failure — cost if wrong: none
- Task 6: Ruling: dev stack restarted with taskkill on the turbo tree, health 200 on 127.0.0.1:3100/internal/health — cost if wrong: none

## Adiado

- welcome and referral emails still describe Althius's iOS/Android/desktop apps, open source and self-hosting; the copy is wrong for Althius and needs a rewrite
- the web terminal's Unix user is still named althius (packages/core/src/node/terminal-server.ts, sandbox images); visible in the shell prompt, belongs with Task 5 or the sandbox image work
- pre-existing Windows-only failures remain: apps/api router.test export.bot (symlink EPERM), packages/core/src/node tests, many packages/adapters sandbox/home/archive tests
- apps/desktop passkeys.test (associatedPasskeyRpIds) fails on this machine and does not depend on anything this plan changed

## Tarefas concluídas

- Task 1: complete (commits af092a8..72e3546)
- Task 2: complete (commits 94e1227..a23491f)
- Task 3: complete (commits a23491f..7548492)
- Task 4: complete (commits 7548492..96eb29f)
- Task 5: complete (commits 96eb29f..b43c93f)
- Task 6: complete (commits 8c4e7f4..f35cd8d)
