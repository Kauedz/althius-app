-- Discovery rounds: a search for new companies, by hand or on a schedule.
CREATE TABLE "discovery_rounds" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "criteria" JSONB NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'manual',
    "maxResults" INTEGER NOT NULL DEFAULT 10,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "nextRunAt" TIMESTAMP(3),
    "runRequestedAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastRunStatus" TEXT,
    "lastRunFound" INTEGER NOT NULL DEFAULT 0,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_rounds_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "discovery_rounds_spaceId_createdAt_idx" ON "discovery_rounds"("spaceId", "createdAt");
CREATE INDEX "discovery_rounds_enabled_nextRunAt_idx" ON "discovery_rounds"("enabled", "nextRunAt");

ALTER TABLE "discovery_rounds" ADD CONSTRAINT "discovery_rounds_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all (the worker reads every workspace's due rounds).
ALTER TABLE "discovery_rounds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "discovery_rounds_system" ON "discovery_rounds" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "discovery_rounds_tenant" ON "discovery_rounds" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
