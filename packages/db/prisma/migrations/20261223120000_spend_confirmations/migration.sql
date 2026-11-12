-- CreateTable
CREATE TABLE "spend_confirmations" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "maxCredits" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByExecutionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spend_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "spend_confirmations_tokenHash_key" ON "spend_confirmations"("tokenHash");

-- CreateIndex
CREATE INDEX "spend_confirmations_spaceId_expiresAt_idx" ON "spend_confirmations"("spaceId", "expiresAt");

-- AddForeignKey
ALTER TABLE "spend_confirmations" ADD CONSTRAINT "spend_confirmations_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
