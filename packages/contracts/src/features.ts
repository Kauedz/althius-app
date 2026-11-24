/**
 * Server- and catalog-level feature flags for Hub layers (Agenda and commercial Inbox).
 * Both default to `true` with no `.env` variable needed in production — Agenda and Inbox live
 * exclusively inside the dedicated Hub area (`/app/hub`), never inside Accounts/Contacts.
 */
export const AGENDA_FEATURE_ENABLED = true;
export const INBOX_FEATURE_ENABLED = true;
