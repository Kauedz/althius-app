-- The evidence a collector keeps on a signal (where it was seen, when, how sure), and a key so the same item is
-- never a second signal for the account. Every column is new and nullable, so the previous release keeps working.
ALTER TABLE "target_account_signals" ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "costCredits" INTEGER,
ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "detector" TEXT,
ADD COLUMN     "evidenceUrl" TEXT,
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "snippet" TEXT,
ADD COLUMN     "typeId" TEXT;

CREATE UNIQUE INDEX "target_account_signals_accountId_dedupeKey_key" ON "target_account_signals"("accountId", "dedupeKey");

-- A key the workspace added so signals can use a service such as Apify.
CREATE TABLE "signal_connectors" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "connectorId" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signal_connectors_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "signal_connectors_spaceId_connectorId_key" ON "signal_connectors"("spaceId", "connectorId");

ALTER TABLE "signal_connectors" ADD CONSTRAINT "signal_connectors_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all.
ALTER TABLE "signal_connectors" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signal_connectors_system" ON "signal_connectors" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "signal_connectors_tenant" ON "signal_connectors" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
