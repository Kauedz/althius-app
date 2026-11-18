-- Caches of scraped query runs and resolved company entities (company-level public facts only).
CREATE TABLE "discovery_scrape_runs" (
    "id" TEXT NOT NULL,
    "signal" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "queryHash" TEXT NOT NULL,
    "queryText" TEXT NOT NULL,
    "itemsJson" JSONB NOT NULL,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "costMicros" INTEGER NOT NULL DEFAULT 0,
    "fromBuild" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_scrape_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "discovery_scrape_runs_signal_queryHash_expiresAt_idx" ON "discovery_scrape_runs"("signal", "queryHash", "expiresAt");
CREATE INDEX "discovery_scrape_runs_expiresAt_idx" ON "discovery_scrape_runs"("expiresAt");

CREATE TABLE "discovery_entities" (
    "id" TEXT NOT NULL,
    "keyType" TEXT NOT NULL,
    "keyValue" TEXT NOT NULL,
    "displayName" TEXT,
    "domain" TEXT,
    "cnpj" TEXT,
    "matchMethod" TEXT,
    "confidence" INTEGER,
    "matchedAt" TIMESTAMP(3),
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_entities_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discovery_entities_keyType_keyValue_key" ON "discovery_entities"("keyType", "keyValue");
CREATE INDEX "discovery_entities_expiresAt_idx" ON "discovery_entities"("expiresAt");
CREATE INDEX "discovery_entities_cnpj_idx" ON "discovery_entities"("cnpj");
