/**
 * Front-end feature flags for deferred product layers (Agenda and commercial Inbox).
 * Both default to `false` when no build-time env var is provided — do not set them in prod `.env`.
 *
 * To re-enable in the future:
 * 1. Set `VITE_ALTHIUS_INBOX=true` and/or `VITE_ALTHIUS_AGENDA=true` at build time
 *    (or flip the defaults here).
 * 2. Flip `AGENDA_FEATURE_ENABLED` / `INBOX_FEATURE_ENABLED` in `packages/contracts/src/features.ts`.
 */
export const INBOX_ENABLED = import.meta.env.VITE_ALTHIUS_INBOX === "true";
export const AGENDA_ENABLED = import.meta.env.VITE_ALTHIUS_AGENDA === "true";
