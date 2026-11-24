-- Additive columns for internal meeting creation and external calendar sync (Google Calendar / Outlook via Composio).
-- All columns are nullable so previous and new releases can run side-by-side safely; existing RLS on meeting_bookings is preserved.
ALTER TABLE "meeting_bookings"
  ADD COLUMN IF NOT EXISTS "title" TEXT,
  ADD COLUMN IF NOT EXISTS "externalEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "externalProvider" TEXT;

CREATE INDEX IF NOT EXISTS "meeting_bookings_spaceId_externalProvider_externalEventId_idx"
  ON "meeting_bookings"("spaceId", "externalProvider", "externalEventId");
