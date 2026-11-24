/**
 * Front-end feature flags for Hub layers (Agenda and commercial Inbox).
 * Both default to `true` with no build-time env var required — Agenda and Inbox live
 * inside the dedicated Hub area (`/app/hub`), never inside Accounts/Contacts.
 * Set `VITE_ALTHIUS_INBOX=false` or `VITE_ALTHIUS_AGENDA=false` at build time only to opt out.
 */
export const INBOX_ENABLED = import.meta.env.VITE_ALTHIUS_INBOX !== "false";
export const AGENDA_ENABLED = import.meta.env.VITE_ALTHIUS_AGENDA !== "false";
