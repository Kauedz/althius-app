-- AlterTable
ALTER TABLE "discovery_candidates" ADD COLUMN "roundId" TEXT;

-- CreateIndex
CREATE INDEX "discovery_candidates_spaceId_roundId_idx" ON "discovery_candidates"("spaceId", "roundId");
