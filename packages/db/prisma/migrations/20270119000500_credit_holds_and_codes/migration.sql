-- CreateTable
CREATE TABLE "platform_credit_holds" (
    "jobId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'held',
    "outcome" TEXT,
    "chargedCredits" INTEGER,
    "failureReason" TEXT,
    "spaceId" TEXT,
    "userId" TEXT,
    "botId" TEXT,
    "runId" TEXT,
    "entryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "platform_credit_holds_pkey" PRIMARY KEY ("jobId")
);

-- CreateTable
CREATE TABLE "platform_credit_codes" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "maxRedemptions" INTEGER NOT NULL DEFAULT 1,
    "redemptions" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "disabledAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_credit_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_credit_code_redemptions" (
    "codeId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_credit_code_redemptions_pkey" PRIMARY KEY ("codeId","organizationId")
);

-- CreateTable
CREATE TABLE "platform_credit_code_limits" (
    "keyHash" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "platform_credit_code_limits_pkey" PRIMARY KEY ("keyHash","windowStart")
);

-- CreateIndex
CREATE INDEX "platform_credit_holds_organizationId_status_idx" ON "platform_credit_holds"("organizationId", "status");

-- CreateIndex
CREATE INDEX "platform_credit_holds_status_createdAt_idx" ON "platform_credit_holds"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "platform_credit_codes_codeHash_key" ON "platform_credit_codes"("codeHash");

-- AddForeignKey
ALTER TABLE "platform_credit_holds" ADD CONSTRAINT "platform_credit_holds_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_credit_code_redemptions" ADD CONSTRAINT "platform_credit_code_redemptions_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "platform_credit_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_credit_code_redemptions" ADD CONSTRAINT "platform_credit_code_redemptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

