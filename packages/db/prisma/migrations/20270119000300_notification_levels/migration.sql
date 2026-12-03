-- W1a-2: notification levels (OpenBot NotificationMatrix), additive.
-- Space level + mute per person live on the existing per-(space, user) row; a bot can override the level.
-- Existing rows keep today's behavior: level 'all', not muted, no bot override.
-- RLS is unchanged: "bots" keeps its tenant policy; "notification_preferences" has no RLS today and this
-- migration does not change that. The API reads and writes it only with explicit "spaceId" and "userId" filters.
ALTER TABLE "notification_preferences" ADD COLUMN IF NOT EXISTS "level" TEXT NOT NULL DEFAULT 'all';
ALTER TABLE "notification_preferences" ADD COLUMN IF NOT EXISTS "muted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "notification_preferences" ADD COLUMN IF NOT EXISTS "mutedUntil" TIMESTAMP(3);
ALTER TABLE "bots" ADD COLUMN IF NOT EXISTS "notificationLevel" TEXT;

DO $$
BEGIN
  ALTER TABLE "notification_preferences"
    ADD CONSTRAINT "notification_preferences_level_chk"
    CHECK ("level" IN ('all', 'needs-me', 'nothing')) NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "bots"
    ADD CONSTRAINT "bots_notificationLevel_chk"
    CHECK ("notificationLevel" IS NULL OR "notificationLevel" IN ('all', 'needs-me', 'nothing')) NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "notification_preferences" VALIDATE CONSTRAINT "notification_preferences_level_chk";
ALTER TABLE "bots" VALIDATE CONSTRAINT "bots_notificationLevel_chk";
