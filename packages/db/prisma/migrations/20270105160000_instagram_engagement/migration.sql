-- Additive migration for Instagram B2B Engagement signal and LGPD profile cache
CREATE TABLE "instagram_engagements" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "postUrl" TEXT,
    "commentId" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "commentText" TEXT,
    "matchedAccountId" TEXT,
    "matchedContactId" TEXT,
    "confidence" TEXT NOT NULL DEFAULT 'unmatched',
    "matchReason" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instagram_engagements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "instagram_profile_cache" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "fullName" TEXT,
    "biography" TEXT,
    "externalUrl" TEXT,
    "isBusinessAccount" BOOLEAN NOT NULL DEFAULT false,
    "businessCategory" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_profile_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "instagram_engagements_spaceId_postId_kind_handle_commentId_key" ON "instagram_engagements"("spaceId", "postId", "kind", "handle", "commentId");
CREATE INDEX "instagram_engagements_spaceId_confidence_occurredAt_idx" ON "instagram_engagements"("spaceId", "confidence", "occurredAt");
CREATE INDEX "instagram_engagements_spaceId_handle_idx" ON "instagram_engagements"("spaceId", "handle");
CREATE INDEX "instagram_engagements_expiresAt_idx" ON "instagram_engagements"("expiresAt");

CREATE UNIQUE INDEX "instagram_profile_cache_spaceId_handle_key" ON "instagram_profile_cache"("spaceId", "handle");
CREATE INDEX "instagram_profile_cache_expiresAt_idx" ON "instagram_profile_cache"("expiresAt");

ALTER TABLE "instagram_engagements" ADD CONSTRAINT "instagram_engagements_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "instagram_engagements" ADD CONSTRAINT "instagram_engagements_matchedAccountId_fkey" FOREIGN KEY ("matchedAccountId") REFERENCES "target_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "instagram_engagements" ADD CONSTRAINT "instagram_engagements_matchedContactId_fkey" FOREIGN KEY ("matchedContactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "instagram_profile_cache" ADD CONSTRAINT "instagram_profile_cache_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security matching 20261021140000_row_level_security
ALTER TABLE "instagram_engagements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "instagram_engagements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "instagram_engagements_tenant" ON "instagram_engagements"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "instagram_engagements_system" ON "instagram_engagements"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "instagram_profile_cache" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "instagram_profile_cache" FORCE ROW LEVEL SECURITY;
CREATE POLICY "instagram_profile_cache_tenant" ON "instagram_profile_cache"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "instagram_profile_cache_system" ON "instagram_profile_cache"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
