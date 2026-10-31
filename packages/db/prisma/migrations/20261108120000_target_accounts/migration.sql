-- Additive: the previous release never reads these tables.
CREATE TABLE "target_accounts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "segment" TEXT,
    "fit" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'discovery',
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "target_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "target_contacts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "linkedinUrl" TEXT,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "target_contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "target_account_signals" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "source" TEXT,
    "firedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "target_account_signals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "target_accounts_spaceId_domain_key" ON "target_accounts"("spaceId", "domain");
CREATE INDEX "target_accounts_spaceId_stage_idx" ON "target_accounts"("spaceId", "stage");
CREATE INDEX "target_accounts_spaceId_createdAt_idx" ON "target_accounts"("spaceId", "createdAt");
CREATE UNIQUE INDEX "target_contacts_accountId_email_key" ON "target_contacts"("accountId", "email");
CREATE INDEX "target_contacts_accountId_idx" ON "target_contacts"("accountId");
CREATE INDEX "target_contacts_spaceId_idx" ON "target_contacts"("spaceId");
CREATE INDEX "target_account_signals_accountId_firedAt_idx" ON "target_account_signals"("accountId", "firedAt");
CREATE INDEX "target_account_signals_spaceId_idx" ON "target_account_signals"("spaceId");

ALTER TABLE "target_accounts" ADD CONSTRAINT "target_accounts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_accounts" ADD CONSTRAINT "target_accounts_createdByBotId_fkey" FOREIGN KEY ("createdByBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_accounts" ADD CONSTRAINT "target_accounts_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_contacts" ADD CONSTRAINT "target_contacts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_contacts" ADD CONSTRAINT "target_contacts_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_contacts" ADD CONSTRAINT "target_contacts_createdByBotId_fkey" FOREIGN KEY ("createdByBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_contacts" ADD CONSTRAINT "target_contacts_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_account_signals" ADD CONSTRAINT "target_account_signals_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_account_signals" ADD CONSTRAINT "target_account_signals_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_account_signals" ADD CONSTRAINT "target_account_signals_createdByBotId_fkey" FOREIGN KEY ("createdByBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_account_signals" ADD CONSTRAINT "target_account_signals_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same tenant and system policies as the other space-scoped tables (20261022120000).
DO $$
DECLARE
  protected text;
BEGIN
  FOREACH protected IN ARRAY ARRAY['target_accounts', 'target_contacts', 'target_account_signals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', protected);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (current_setting(''app.rls_bypass'', true) = ''on'')',
      protected || '_system', protected);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("spaceId" = NULLIF(current_setting(''app.space_id'', true), ''''))',
      protected || '_tenant', protected);
  END LOOP;
END $$;
