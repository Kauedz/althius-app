# Althius, fase 3 (casca e menu de módulos): registro de decisões

Decisões tomadas durante a execução do plano `docs/superpowers/plans/2026-10-30-althius-fase3-casca.md`, com o custo se estiverem erradas, e o que ficou adiado. Texto do registro de execução, sem edição.

## Decisões

- Task 2: Ruling: the guard for the first-bot redirects wraps redirectKeepingOverlay inside Shell.tsx (suspendOnModulePage, unit tested) instead of editing useSpaceRoster, which has three redirect sites — cost if wrong: a new redirect added to the hook would need the same wrap
- Task 2: Ruling: the chat stays mounted but hidden on a module page (class hidden/contents, the pattern the sidebar already uses) and the composer is skipped, so returning to Agentes keeps the thread — cost if wrong: the chat keeps running its effects while hidden
- Task 2: Ruling: routing and ShellPage are not covered by a full render test (1200-line integration component); coverage is routeModulePage and suspendOnModulePage unit tests, ModulePage tests and the existing 567 page tests, plus the browser check by Kaue — cost if wrong: a redirect path I did not see could still fire
- Task 2: Ruling: page routes come from SHELL_MODULES in App.tsx so the registry is the single source of the paths — plan did not say; cost if wrong: none
- Task 3: Ruling: what each module does on click is a pure function (moduleAction, in the registry) because ShellSidebar needs billing and query providers to render in a test; the plan's tests for Aprovacoes and Conexoes became moduleAction tests, and the component test covers names, order, aria-current and the collapsed state — cost if wrong: the glue in Shell.tsx (selectModule) is only covered by types and the browser check
- Task 3: Ruling: the bot roster, search and archive are hidden by a route-based showRoster, so opening Settings over the chat does not make the roster flicker; the highlighted module still follows the overlay — cost if wrong: none
- Task 3: Ruling: the roster-only-under-Agentes and phone-drawer-closes behaviours (setMobileSidebarOpen(false) in selectModule) are not unit tested; they were checked in a preview of the menu and by reading, and need Kaue's browser check — cost if wrong: a visible glitch in the drawer or roster
- Task 3: Ruling: icons are Building2, Send, Bot, Radar, ShieldCheck, Plug and Settings from lucide, the family the app already uses; the Kaue rule is no hand-drawn icons — cost if wrong: swap one import
- Task 4: Ruling: the Connect apps button with the connected app logos stays in the footer — the plan only removed duplicates from the user menu, and the button shows what is connected; Conexoes in the module menu opens the same screen — cost if wrong: one duplicate entry point, removable later
- Task 4: Ruling: AppearancePicker was extracted from AccountSettingsOverlay into components/AppearancePicker.tsx so Settings and the footer share one control and one set of test ids — cost if wrong: none
- Task 4: Ruling: Invite friends and Docs stay as they were (Docs still links to the Rakazo self-host guide) — the plan left them to Kaue — cost if wrong: Docs points at the upstream project
- Task 5: Ruling: pt-BR translates the six new module names (Contas e Contatos, Agentes, Conexoes, Modulos, Sequencias, Sinais); the other languages fall back to English for them, as they already do for many messages — cost if wrong: untranslated menu in 12 languages
- Task 5: Ruling: e2e updated, not run — artifacts-tab, auth-lifecycle, settings-shell and the openUserSettings helper now expect the theme choice in the account menu and click Settings in the module menu without opening the account menu first — cost if wrong: a failing e2e in CI
- Task 5: Ruling: whole apps/web/src suite passed 180 files and 1701 tests with no failures and no infrastructure errors — cost if wrong: none

## Adiado

- switching workspace from a module page takes the user to the other workspace's chat, as before; keeping the module needs the space switch to accept module paths, because initialBootstrapTarget only knows chat paths and anything else reloads the page
- Contas e Contatos, Sinais and Sequencias are empty pages with only a title until phases 4 to 7
- Onboarding with percentage is out of this phase (depends on the ICP, project 2)
- Docs in the account menu still links to the upstream Rakazo self-host guide and Invite friends is the upstream referral; Kaue decides whether they stay
- roster-only-under-Agentes, drawer closing and selectModule are covered by types, a preview of the menu and reading, not by a ShellPage render test; Kaue's browser check is the proof

## Tarefas concluídas

- Task 1: complete (commits 6c25ad7..3cd4d41)
- Task 2: complete (commits 3cd4d41..1acb646)
- Task 3: complete (commits 1acb646..131a8a9)
- Task 4: complete (commits 131a8a9..8a6f709)
- Task 5: complete (commits 8a6f709..e5be521)
