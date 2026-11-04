-- Platform credits: a per-organization account (locked while a spend is decided) and the journal the balance is derived from.
CREATE TABLE "platform_credit_accounts" (
    "organizationId" TEXT NOT NULL,
    "monthlyAllowance" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_credit_accounts_pkey" PRIMARY KEY ("organizationId")
);

CREATE TABLE "platform_credit_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "topupCredits" INTEGER NOT NULL DEFAULT 0,
    "action" TEXT,
    "costMicros" BIGINT,
    "spaceId" TEXT,
    "userId" TEXT,
    "botId" TEXT,
    "runId" TEXT,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_credit_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "platform_credit_entries_source_key" ON "platform_credit_entries"("source");
CREATE INDEX "platform_credit_entries_organizationId_createdAt_idx" ON "platform_credit_entries"("organizationId", "createdAt");

ALTER TABLE "platform_credit_accounts" ADD CONSTRAINT "platform_credit_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_credit_entries" ADD CONSTRAINT "platform_credit_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
