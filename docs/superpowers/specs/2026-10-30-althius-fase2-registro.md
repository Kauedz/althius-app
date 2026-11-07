# Althius, fase 2 (Orbe e corpos celestes): registro de decisões

Decisões tomadas durante a execução do plano `docs/superpowers/plans/2026-10-30-althius-fase2-orbe-e-corpos-celestes.md`, com o custo se estiverem erradas, e o que ficou adiado. Texto do registro de execução, sem edição.

## Decisões

- Task 2: Ruling: motion is CSS only (no JS hook) and the reduced-motion rule is asserted by reading celestial-body.css — the logo avatar's JS visibility hook is not needed for a plain CSS bob — cost if wrong: avatars off screen keep animating, negligible
- Task 2: Ruling: visual check used a throwaway page served by vite (deleted before commit) instead of the e2e fixture, so shared test tooling stays untouched (AGENTS.md) — cost if wrong: none
- Task 3: Ruling: CelestialBody now emits only the defs its body uses and sizes itself with an inline style (Button sizes bare SVGs) — the old shaped avatar had a test for that — cost if wrong: none
- Task 3: Ruling: avatar-studio-popover.test, create-bot-dialog.test and the e2e avatar specs still pin the organic markup and belong to Task 4 (the studio), so Task 3's run excludes them — cost if wrong: they stay red until Task 4
- Task 3: Ruling: apps/mobile keeps the old organic and shipped-shape drawings from @althius/core (no mobile app ships) — cost if wrong: mobile avatars look different from web
- Task 4: Ruling: the create dialog no longer saves a pinned shape_N; picking one of the eight bodies sends the organic family of that body, as the old Original row did, so the server still derives the id and every client draws the same body — the old second row and its test were removed; editing a bot still saves shape_N — cost if wrong: a new bot cannot be created pinned to a shape from the dialog
- Task 4: Ruling: the eight body buttons keep the already translated name Shape N instead of a name per body — no new strings beyond the two tab names — cost if wrong: screen readers hear a number, not a name
- Task 4: Ruling: Planets is translated in all 13 other languages (my own translations); Orbe is a proper name, set to Orbe in pt-BR and left to fall back to the source in the rest — cost if wrong: a translation to fix in some language
- Task 4: Ruling: e2e specs avatar-studio, group-chats and peer-messages were updated to the new classes and tab names but not run (AGENTS.md: CI runs them) — cost if wrong: a failing e2e in CI
- Task 5: Ruling: the silhouette is a periodic C2 cubic spline through twelve anchors (twelve segments, the existing test limit), generated once and pasted as a constant; it passes the unchanged smoothness test — cost if wrong: redrawing needs a generator again
- Task 5: Ruling: eyes use the classic gray-alien slant (outer corners down), drawn by rotating the ellipse inside the blink group, so the CSS blink and gaze animations are untouched — cost if wrong: Kaue may prefer the opposite tilt (one sign in LOGO_EYE usage)
- Task 5: Ruling: constants named LOGO_ANTENNA_PATHS and LOGO_ANTENNA_BULBS (stalks and bulbs) plus LOGO_EYE, as the plan listed; antennas do not animate — cost if wrong: a sway animation is a later addition
- Task 5: Ruling: apps/mobile draws Orbe's new silhouette with its own old eye positions and no antennas (no mobile app ships) — cost if wrong: mobile Orbe looks off
- Task 6: Ruling: apps/web/e2e/logo-avatars.spec.ts updated for Orbe's eye centers (36 and 64), spacing (28) and eye-inside-body sampling (reads rx, ry, cy from the element) but not run (AGENTS.md); a core unit test covers the same eyes-inside-head property across the gaze travel and was shown to fail when the reach is widened — cost if wrong: an e2e could still fail in CI on some other ghost-specific number
- Task 6: Ruling: wide run of packages/core/src, packages/ui-web and apps/web/src: 4000 passed, 4 files failed, all known and unrelated — packages/core/src/node desktop-runtime, shutdown-signals and terminal-server (Windows) and apps/web SubscriptionGate.test (30s timeout under load, passes alone 3 of 3) — cost if wrong: none
- Task 6: Ruling: task-done runs the clean avatar subset because the wide run contains the known Windows failures and task-done records nothing on failure — cost if wrong: none

## Adiado

- apps/mobile draws Orbe's new silhouette with its old eye positions and no antennas, and keeps the old organic and shape drawings (no mobile app ships)
- the e2e specs avatar-studio, group-chats, peer-messages and logo-avatars were updated but never run here; CI will run them
- the antennas do not animate; a gentle sway is possible later
- the unix user in the bot computer images is still althius, with /home/althius hardcoded in about 40 files (packages/adapters, infra/sandboxes); it needs rebuilt images and cannot be verified without Linux and Docker

## Tarefas concluídas

- Task 1: complete (commits a536c3b..6b48819)
- Task 2: complete (commits 6b48819..0548ab4)
- Task 3: complete (commits 0548ab4..c660c15)
- Task 4: complete (commits c660c15..7033b04)
- Task 5: complete (commits 7033b04..41693c2)
- Task 6: complete (commits 41693c2d1..eb57be6)
