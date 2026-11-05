-- The hidden-customer test: a WhatsApp account kept apart from the sequence senders, the tests it sends, and the
-- rooms whose replies belong to a test and not to a prospect. Existing accounts default to sequence senders.
ALTER TABLE "sender_accounts" ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT 'sequence';

ALTER TABLE "matrix_chats" ADD COLUMN     "probeId" TEXT;

CREATE TABLE "signal_probes" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "toPhone" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "firstReplyAt" TIMESTAMP(3),
    "replies" JSONB NOT NULL DEFAULT '[]',
    "score" JSONB,
    "summary" TEXT,
    "signalId" TEXT,
    "creditEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signal_probes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "signal_probes_spaceId_createdAt_idx" ON "signal_probes"("spaceId", "createdAt");

CREATE INDEX "signal_probes_accountId_createdAt_idx" ON "signal_probes"("accountId", "createdAt");

ALTER TABLE "signal_probes" ADD CONSTRAINT "signal_probes_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "signal_probes" ADD CONSTRAINT "signal_probes_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all.
ALTER TABLE "signal_probes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signal_probes_system" ON "signal_probes" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "signal_probes_tenant" ON "signal_probes" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
