-- Catalog of Apify discovery actors with pinned builds, priority ordering, and health status.
CREATE TABLE "discovery_actors" (
    "id" TEXT NOT NULL,
    "signal" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "build" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 10,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "mapper" TEXT NOT NULL,
    "inputTemplate" JSONB NOT NULL,
    "maxWaitSecs" INTEGER NOT NULL DEFAULT 90,
    "memoryMbytes" INTEGER NOT NULL DEFAULT 1024,
    "estCostMicros" INTEGER NOT NULL DEFAULT 0,
    "observedCostMicros" INTEGER,
    "lastHealthAt" TIMESTAMP(3),
    "lastHealthOk" BOOLEAN,
    "healthNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_actors_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discovery_actors_signal_actorId_key" ON "discovery_actors"("signal", "actorId");
CREATE INDEX "discovery_actors_signal_enabled_priority_idx" ON "discovery_actors"("signal", "enabled", "priority");
