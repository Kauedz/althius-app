-- AlterTable
ALTER TABLE "invitation" ADD COLUMN "spaceId" TEXT;

-- CreateIndex
CREATE INDEX "invitation_spaceId_idx" ON "invitation"("spaceId");

-- AddForeignKey
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
