-- What each call to a data service really cost, per workspace, so the monthly ceiling holds across instances. Only added to.
CREATE TABLE "platform_provider_costs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "costMicros" BIGINT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_provider_costs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "platform_provider_costs_source_key" ON "platform_provider_costs"("source");
CREATE INDEX "platform_provider_costs_organizationId_createdAt_idx" ON "platform_provider_costs"("organizationId", "createdAt");

ALTER TABLE "platform_provider_costs" ADD CONSTRAINT "platform_provider_costs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
