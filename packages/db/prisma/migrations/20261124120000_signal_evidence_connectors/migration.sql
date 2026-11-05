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
