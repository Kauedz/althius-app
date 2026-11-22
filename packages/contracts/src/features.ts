/**
 * Server- and catalog-level feature flags for deferred product layers.
 * Both default to `false` with no `.env` variable needed in production.
 * Flip to `true` here (and in `apps/web/src/lib/features.ts`) when re-enabling
 * Agenda (layer 2) or commercial Inbox (layer 3).
 */
export const AGENDA_FEATURE_ENABLED = false;
export const INBOX_FEATURE_ENABLED = false;
