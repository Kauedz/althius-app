# Althius Web Redesign — Screen & Surface Inventory

Viewport standard: `1440x900`, `light` and `dark` (`data-theme`). All screenshots in `docs/redesign/` use deterministic synthetic fixture data (zero secrets, zero real customer data).

## 1. Core Shell & Chat (Phase 1 – Phase 4)

| Screen / Surface | Route / Trigger | Phase | Before Light | Before Dark | After Light | After Dark | Status |
|---|---|---|---|---|---|---|---|
| Shell & Chat (`/app/:botId`) | `/app`, `/app/:botId` | 1, 2 | `shell-chat-before-light.png` | `shell-chat-before-dark.png` | `shell-chat-after-light.png` | `shell-chat-after-dark.png` | Pending |
| Shell Collapsed Rail (only rail) | `/app/:botId` (sidebar collapsed) | 2 | `shell-collapsed-before-light.png` | `shell-collapsed-before-dark.png` | `shell-collapsed-after-light.png` | `shell-collapsed-after-dark.png` | Pending |
| Account Menu Popover | `user-menu-trigger` click | 2 | `account-menu-before-light.png` | `account-menu-before-dark.png` | `account-menu-after-light.png` | `account-menu-after-dark.png` | Pending |
| Bot Rail Hover Card | Hover / keyboard focus on bot rail item | 2 | `bot-hover-card-before-light.png` | `bot-hover-card-before-dark.png` | `bot-hover-card-after-light.png` | `bot-hover-card-after-dark.png` | Pending |
| Footer Apps Pill & Modal (`?integrations`) | `?integrations` | 3 | `apps-modal-before-light.png` | `apps-modal-before-dark.png` | `apps-modal-after-light.png` | `apps-modal-after-dark.png` | Pending |
| Skills Dialog (`?skills`) | `?skills` | 3, 9 | `skills-dialog-before-light.png` | `skills-dialog-before-dark.png` | `skills-dialog-after-light.png` | `skills-dialog-after-dark.png` | Pending |
| MCP Servers Overlay (`?mcp`) | `?mcp` | 3, 9 | `mcp-overlay-before-light.png` | `mcp-overlay-before-dark.png` | `mcp-overlay-after-light.png` | `mcp-overlay-after-dark.png` | Pending |
| Right Panel — Screen (`Tela` / `Computer`) | `/app/:botId` + right panel `computer` | 4 | `right-panel-screen-before-light.png` | `right-panel-screen-before-dark.png` | `right-panel-screen-after-light.png` | `right-panel-screen-after-dark.png` | Pending |
| Right Panel — Routines (`Rotinas`) | `/app/:botId` + right panel `routines` | 4 | `right-panel-routines-before-light.png` | `right-panel-routines-before-dark.png` | `right-panel-routines-after-light.png` | `right-panel-routines-after-dark.png` | Pending |
| Right Panel — Advanced (`Avançado`) | `/app/:botId` + right panel `settings` | 4 | `right-panel-advanced-before-light.png` | `right-panel-advanced-before-dark.png` | `right-panel-advanced-after-light.png` | `right-panel-advanced-after-dark.png` | Pending |

## 2. Shell Modules (Phase 5 – Phase 9)

| Screen / Surface | Route / Trigger | Phase | Before Light | Before Dark | After Light | After Dark | Status |
|---|---|---|---|---|---|---|---|
| Marketing — Calendar (Month) | `/app/marketing` | 5 | `marketing-calendar-before-light.png` | `marketing-calendar-before-dark.png` | `marketing-calendar-after-light.png` | `marketing-calendar-after-dark.png` | Pending |
| Marketing — Calendar (Week) | `/app/marketing` (Week toggle) | 5 | `marketing-week-before-light.png` | `marketing-week-before-dark.png` | `marketing-week-after-light.png` | `marketing-week-after-dark.png` | Pending |
| Marketing — Campaigns | `/app/marketing` (Campaigns tab) | 6 | `marketing-campaigns-before-light.png` | `marketing-campaigns-before-dark.png` | `marketing-campaigns-after-light.png` | `marketing-campaigns-after-dark.png` | Pending |
| Marketing — Engagement | `/app/marketing` (Engagement tab) | 9 | `marketing-engagement-before-light.png` | `marketing-engagement-before-dark.png` | `marketing-engagement-after-light.png` | `marketing-engagement-after-dark.png` | Pending |
| Sequences (Accounts, Agenda, Table) | `/app/sequencias` | 7 | `sequences-before-light.png` | `sequences-before-dark.png` | `sequences-after-light.png` | `sequences-after-dark.png` | Pending |
| Sequence Detail | `/app/sequencias/:id` | 7, 9 | `sequence-detail-before-light.png` | `sequence-detail-before-dark.png` | `sequence-detail-after-light.png` | `sequence-detail-after-dark.png` | Pending |
| Accounts Table | `/app/contas` | 8 | `accounts-table-before-light.png` | `accounts-table-before-dark.png` | `accounts-table-after-light.png` | `accounts-table-after-dark.png` | Pending |
| Accounts Kanban | `/app/contas?view=kanban` | 8 | `accounts-kanban-before-light.png` | `accounts-kanban-before-dark.png` | `accounts-kanban-after-light.png` | `accounts-kanban-after-dark.png` | Pending |
| Contacts Table | `/app/contas?tab=contacts` | 8 | `contacts-table-before-light.png` | `contacts-table-before-dark.png` | `contacts-table-after-light.png` | `contacts-table-after-dark.png` | Pending |
| Discovery (Filters + Map/List) | `/app/contas?tab=discovery` | 8 | `discovery-before-light.png` | `discovery-before-dark.png` | `discovery-after-light.png` | `discovery-after-dark.png` | Pending |
| Account Detail | `/app/contas/:id` | 8, 9 | `account-detail-before-light.png` | `account-detail-before-dark.png` | `account-detail-after-light.png` | `account-detail-after-dark.png` | Pending |
| Signals (Reference Pattern) | `/app/sinais` | 9 | `signals-before-light.png` | `signals-before-dark.png` | `signals-after-light.png` | `signals-after-dark.png` | Pending |
| Approvals | `/app/aprovacoes` | 9 | `approvals-before-light.png` | `approvals-before-dark.png` | `approvals-after-light.png` | `approvals-after-dark.png` | Pending |

## 3. Secondary App Routes (Phase 9)

| Screen / Surface | Route / Trigger | Phase | Before Light | Before Dark | After Light | After Dark | Status |
|---|---|---|---|---|---|---|---|
| Group Chat (`/app/g/:groupId`) | `/app/g/:groupId` | 2, 9 | `group-chat-before-light.png` | `group-chat-before-dark.png` | `group-chat-after-light.png` | `group-chat-after-dark.png` | Pending |
| Artifacts List & Viewer | `/app/artifacts`, `/app/artifacts/:artifactId` | 9 | `artifacts-before-light.png` | `artifacts-before-dark.png` | `artifacts-after-light.png` | `artifacts-after-dark.png` | Pending |
| Published Apps | `/app/published-apps` | 9 | `published-apps-before-light.png` | `published-apps-before-dark.png` | `published-apps-after-light.png` | `published-apps-after-dark.png` | Pending |
| Announcements | `/app/announcements` | 9 | `announcements-before-light.png` | `announcements-before-dark.png` | `announcements-after-light.png` | `announcements-after-dark.png` | Pending |
| Ticket Board | `/app/board` | 9 | `board-before-light.png` | `board-before-dark.png` | `board-after-light.png` | `board-after-dark.png` | Pending |
| Team Map (Company Graph) | `/app/equipe` | 9 | `team-map-before-light.png` | `team-map-before-dark.png` | `team-map-after-light.png` | `team-map-after-dark.png` | Pending |
| Automations | `/app/automations` | 9 | `automations-before-light.png` | `automations-before-dark.png` | `automations-after-light.png` | `automations-after-dark.png` | Pending |
| Screens Grid | `/app/screens` | 9 | `screens-before-light.png` | `screens-before-dark.png` | `screens-after-light.png` | `screens-after-dark.png` | Pending |
| Custom Nav Link | `/app/x/:linkId` | 9 | `nav-link-before-light.png` | `nav-link-before-dark.png` | `nav-link-after-light.png` | `nav-link-after-dark.png` | Pending |

## 4. Settings Overlay Sections (`?settings=<section>`, Phase 9)

| Section (`settings-nav.ts` / `shell-overlay.ts`) | Query Param | Phase | Before Light | Before Dark | After Light | After Dark | Status |
|---|---|---|---|---|---|---|---|
| General | `?settings=general` | 9 | `settings-general-before-light.png` | `settings-general-before-dark.png` | `settings-general-after-light.png` | `settings-general-after-dark.png` | Pending |
| Space | `?settings=space` | 9 | `settings-space-before-light.png` | `settings-space-before-dark.png` | `settings-space-after-light.png` | `settings-space-after-dark.png` | Pending |
| Models | `?settings=models` | 9 | `settings-models-before-light.png` | `settings-models-before-dark.png` | `settings-models-after-light.png` | `settings-models-after-dark.png` | Pending |
| Memory | `?settings=memory` | 9 | `settings-memory-before-light.png` | `settings-memory-before-dark.png` | `settings-memory-after-light.png` | `settings-memory-after-dark.png` | Pending |
| Voice | `?settings=voice` | 9 | `settings-voice-before-light.png` | `settings-voice-before-dark.png` | `settings-voice-after-light.png` | `settings-voice-after-dark.png` | Pending |
| Confirmations | `?settings=confirmations` | 9 | `settings-confirmations-before-light.png` | `settings-confirmations-before-dark.png` | `settings-confirmations-after-light.png` | `settings-confirmations-after-dark.png` | Pending |
| Vault | `?settings=vault` | 9 | `settings-vault-before-light.png` | `settings-vault-before-dark.png` | `settings-vault-after-light.png` | `settings-vault-after-dark.png` | Pending |
| Messaging | `?settings=messaging` | 9 | `settings-messaging-before-light.png` | `settings-messaging-before-dark.png` | `settings-messaging-after-light.png` | `settings-messaging-after-dark.png` | Pending |
| Payment Wallet | `?settings=wallet` | 9 | `settings-wallet-before-light.png` | `settings-wallet-before-dark.png` | `settings-wallet-after-light.png` | `settings-wallet-after-dark.png` | Pending |
| Usage | `?settings=usage` | 9 | `settings-usage-before-light.png` | `settings-usage-before-dark.png` | `settings-usage-after-light.png` | `settings-usage-after-dark.png` | Pending |
| Computer & Devices | `?settings=computer` | 9 | `settings-computer-before-light.png` | `settings-computer-before-dark.png` | `settings-computer-after-light.png` | `settings-computer-after-dark.png` | Pending |
| Billing | `?settings=billing` | 9 | `settings-billing-before-light.png` | `settings-billing-before-dark.png` | `settings-billing-after-light.png` | `settings-billing-after-dark.png` | Pending |
| Updates | `?settings=updates` | 9 | `settings-updates-before-light.png` | `settings-updates-before-dark.png` | `settings-updates-after-light.png` | `settings-updates-after-dark.png` | Pending |

## 5. Admin, Auth, Onboarding, Docs, Callbacks, Modals & Utility States (Phase 9)

| Screen / Surface | Route / Trigger | Phase | Before Light | Before Dark | After Light | After Dark | Status |
|---|---|---|---|---|---|---|---|
| Admin Intelligence (`clients`, `access`, `services`) | `/admin/intelligence` | 9 | `admin-intelligence-before-light.png` | `admin-intelligence-before-dark.png` | `admin-intelligence-after-light.png` | `admin-intelligence-after-dark.png` | Pending |
| Admin Plugins | `/admin/plugins` | 9 | `admin-plugins-before-light.png` | `admin-plugins-before-dark.png` | `admin-plugins-after-light.png` | `admin-plugins-after-dark.png` | Pending |
| Admin Announcements | `/admin/announcements` | 9 | `admin-announcements-before-light.png` | `admin-announcements-before-dark.png` | `admin-announcements-after-light.png` | `admin-announcements-after-dark.png` | Pending |
| Welcome Landing | `/` (signed out) | 9 | `welcome-before-light.png` | `welcome-before-dark.png` | `welcome-after-light.png` | `welcome-after-dark.png` | Pending |
| Sign In / Sign Up | `/sign-in`, `/sign-up` | 9 | `sign-in-before-light.png` | `sign-in-before-dark.png` | `sign-in-after-light.png` | `sign-in-after-dark.png` | Pending |
| Forgot / Reset Password | `/forgot-password`, `/reset-password` | 9 | `forgot-password-before-light.png` | `forgot-password-before-dark.png` | `forgot-password-after-light.png` | `forgot-password-after-dark.png` | Pending |
| Invite Acceptance | `/invite/:invitationId` | 9 | `invite-before-light.png` | `invite-before-dark.png` | `invite-after-light.png` | `invite-after-dark.png` | Pending |
| Onboarding Wizard | `/onboarding/:step?` | 9 | `onboarding-before-light.png` | `onboarding-before-dark.png` | `onboarding-after-light.png` | `onboarding-after-dark.png` | Pending |
| Docs Portal | `/docs`, `/docs/:section`, `/docs/:section/:page` | 9 | `docs-before-light.png` | `docs-before-dark.png` | `docs-after-light.png` | `docs-after-dark.png` | Pending |
| OAuth / Install / Connect Callbacks | `/mcp/oauth/callback`, `/messaging/slack/callback`, `/connect/:step`, `/integrations/setup`, `/integrations/callback` | 9 | `callbacks-before-light.png` | `callbacks-before-dark.png` | `callbacks-after-light.png` | `callbacks-after-dark.png` | Pending |
| Command Palette & Shell Dialogs | `Cmd+K`, Create Bot, Archived Chats, Avatar Studio | 2, 9 | `command-palette-before-light.png` | `command-palette-before-dark.png` | `command-palette-after-light.png` | `command-palette-after-dark.png` | Pending |
| Paywall / NotFound / Loading / Error | `*`, blocked billing, loading pulse, boundary | 1, 9 | `not-found-before-light.png` | `not-found-before-dark.png` | `not-found-after-light.png` | `not-found-after-dark.png` | Pending |
