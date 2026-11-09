-- AlterTable
ALTER TABLE "target_accounts" ADD COLUMN "assignedUserId" TEXT;

-- Backfill existing accounts: assigned to their creator if any
UPDATE "target_accounts" SET "assignedUserId" = "createdByUserId" WHERE "assignedUserId" IS NULL AND "createdByUserId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "target_accounts_spaceId_assignedUserId_idx" ON "target_accounts"("spaceId", "assignedUserId");

-- AddForeignKey
ALTER TABLE "target_accounts" ADD CONSTRAINT "target_accounts_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- DropIndex
DROP INDEX IF EXISTS "bots_spaceId_spawnKey_key";

-- CreateIndex
CREATE UNIQUE INDEX "bots_spaceId_userId_spawnKey_key" ON "bots"("spaceId", "userId", "spawnKey");
