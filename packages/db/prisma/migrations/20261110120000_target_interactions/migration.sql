-- Additive: the previous release never reads this table.
CREATE TABLE "target_interactions" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "kind" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "target_interactions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "target_interactions_accountId_occurredAt_idx" ON "target_interactions"("accountId", "occurredAt");
CREATE INDEX "target_interactions_spaceId_idx" ON "target_interactions"("spaceId");

ALTER TABLE "target_interactions" ADD CONSTRAINT "target_interactions_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_interactions" ADD CONSTRAINT "target_interactions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_interactions" ADD CONSTRAINT "target_interactions_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_interactions" ADD CONSTRAINT "target_interactions_createdByBotId_fkey" FOREIGN KEY ("createdByBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_interactions" ADD CONSTRAINT "target_interactions_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same tenant and system policies as the other space-scoped tables (20261022120000).
ALTER TABLE "target_interactions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "target_interactions_system" ON "target_interactions" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "target_interactions_tenant" ON "target_interactions" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
