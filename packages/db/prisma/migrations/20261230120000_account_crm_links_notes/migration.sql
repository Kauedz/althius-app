-- The company's record in a connected CRM, the notes of an account (written here or read from that CRM), and what is
-- needed to tell who wrote a message in a bridged chat. All of it is added: the previous release never reads or writes it.
ALTER TABLE "target_accounts" ADD COLUMN     "crmCheckedAt" TIMESTAMP(3);

ALTER TABLE "matrix_chats" ADD COLUMN     "personMxid" TEXT;

CREATE TABLE "account_crm_links" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "externalName" TEXT,
    "externalUrl" TEXT,
    "matchedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "stageBeforeCrm" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "missingChecks" INTEGER NOT NULL DEFAULT 0,
    "notesSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_crm_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "account_notes" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "provider" TEXT,
    "externalId" TEXT,
    "authorUserId" TEXT,
    "authorName" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "account_crm_links_accountId_provider_key" ON "account_crm_links"("accountId", "provider");

CREATE UNIQUE INDEX "account_crm_links_spaceId_provider_externalId_key" ON "account_crm_links"("spaceId", "provider", "externalId");

CREATE INDEX "account_crm_links_spaceId_status_idx" ON "account_crm_links"("spaceId", "status");

CREATE UNIQUE INDEX "account_notes_accountId_provider_externalId_key" ON "account_notes"("accountId", "provider", "externalId");

CREATE INDEX "account_notes_accountId_occurredAt_idx" ON "account_notes"("accountId", "occurredAt");

CREATE INDEX "account_notes_spaceId_idx" ON "account_notes"("spaceId");

ALTER TABLE "account_crm_links" ADD CONSTRAINT "account_crm_links_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "account_crm_links" ADD CONSTRAINT "account_crm_links_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "account_notes" ADD CONSTRAINT "account_notes_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "account_notes" ADD CONSTRAINT "account_notes_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "account_notes" ADD CONSTRAINT "account_notes_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all.
ALTER TABLE "account_crm_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "account_crm_links_system" ON "account_crm_links" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "account_crm_links_tenant" ON "account_crm_links" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

ALTER TABLE "account_notes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "account_notes_system" ON "account_notes" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "account_notes_tenant" ON "account_notes" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
