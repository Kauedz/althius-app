-- People in a group chat besides its creator, and who wrote each message. Only a new table and a
-- nullable column; the previous release ignores both and keeps treating the creator as the only person.
-- CreateTable
CREATE TABLE "chat_group_people" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "sectionId" TEXT,
    "unread" BOOLEAN NOT NULL DEFAULT false,
    "lastReadSeq" INTEGER NOT NULL DEFAULT -1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_group_people_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "messages" ADD COLUMN "authorUserId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "chat_group_people_groupId_userId_key" ON "chat_group_people"("groupId", "userId");

-- CreateIndex
CREATE INDEX "chat_group_people_userId_idx" ON "chat_group_people"("userId");

-- CreateIndex
CREATE INDEX "chat_group_people_sectionId_idx" ON "chat_group_people"("sectionId");

-- AddForeignKey
ALTER TABLE "chat_group_people" ADD CONSTRAINT "chat_group_people_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "chat_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_group_people" ADD CONSTRAINT "chat_group_people_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_group_people" ADD CONSTRAINT "chat_group_people_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "bot_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
