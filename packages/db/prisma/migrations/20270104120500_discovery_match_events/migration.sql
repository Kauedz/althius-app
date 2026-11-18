-- Match confidence and funnel outcome events per workspace discovery run.
CREATE TABLE "discovery_match_events" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "roundId" TEXT,
    "signal" TEXT,
    "actorId" TEXT,
    "entityName" TEXT NOT NULL,
    "domain" TEXT,
    "domainOrigin" TEXT,
    "cnpj" TEXT,
    "layer" TEXT,
    "method" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL,
    "tier" TEXT NOT NULL,
    "conflict" BOOLEAN NOT NULL DEFAULT false,
    "passedFilter" BOOLEAN NOT NULL DEFAULT false,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "leftReason" TEXT,
    "fromCache" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discovery_match_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "discovery_match_events_spaceId_createdAt_idx" ON "discovery_match_events"("spaceId", "createdAt");
CREATE INDEX "discovery_match_events_roundId_idx" ON "discovery_match_events"("roundId");
CREATE INDEX "discovery_match_events_signal_tier_idx" ON "discovery_match_events"("signal", "tier");

ALTER TABLE "discovery_match_events" ADD CONSTRAINT "discovery_match_events_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "discovery_match_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "discovery_match_events_system" ON "discovery_match_events" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "discovery_match_events_tenant" ON "discovery_match_events" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
