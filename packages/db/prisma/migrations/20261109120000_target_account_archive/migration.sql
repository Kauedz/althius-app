-- Additive: a nullable column and an index. The previous release never reads target_accounts.
ALTER TABLE "target_accounts" ADD COLUMN "archivedAt" TIMESTAMP(3);
CREATE INDEX "target_accounts_spaceId_archivedAt_idx" ON "target_accounts"("spaceId", "archivedAt");
