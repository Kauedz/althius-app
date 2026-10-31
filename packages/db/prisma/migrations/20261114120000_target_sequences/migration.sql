-- Additive: the previous release never reads these tables.
CREATE TABLE "target_sequences" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "pauseReason" TEXT,
    "endedBy" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "target_sequences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "target_sequence_steps" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "contactId" TEXT,
    "order" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "delayDays" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "target_sequence_steps_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "target_sequences_accountId_status_idx" ON "target_sequences"("accountId", "status");
CREATE INDEX "target_sequences_spaceId_status_idx" ON "target_sequences"("spaceId", "status");
CREATE UNIQUE INDEX "target_sequence_steps_sequenceId_order_key" ON "target_sequence_steps"("sequenceId", "order");
CREATE INDEX "target_sequence_steps_spaceId_idx" ON "target_sequence_steps"("spaceId");

ALTER TABLE "target_sequences" ADD CONSTRAINT "target_sequences_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_sequences" ADD CONSTRAINT "target_sequences_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_sequences" ADD CONSTRAINT "target_sequences_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_sequences" ADD CONSTRAINT "target_sequences_createdByBotId_fkey" FOREIGN KEY ("createdByBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_sequences" ADD CONSTRAINT "target_sequences_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "target_sequence_steps" ADD CONSTRAINT "target_sequence_steps_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_sequence_steps" ADD CONSTRAINT "target_sequence_steps_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "target_sequences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_sequence_steps" ADD CONSTRAINT "target_sequence_steps_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same tenant and system policies as the other space-scoped tables (20261022120000).
DO $$
DECLARE
  protected text;
BEGIN
  FOREACH protected IN ARRAY ARRAY['target_sequences', 'target_sequence_steps'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', protected);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (current_setting(''app.rls_bypass'', true) = ''on'')',
      protected || '_system', protected);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("spaceId" = NULLIF(current_setting(''app.space_id'', true), ''''))',
      protected || '_tenant', protected);
  END LOOP;
END $$;
