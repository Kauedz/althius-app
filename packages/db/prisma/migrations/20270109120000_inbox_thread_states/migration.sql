-- CreateTable
CREATE TABLE "inbox_thread_states" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "contactKey" TEXT NOT NULL DEFAULT '__none__',
    "channel" TEXT NOT NULL,
    "assignedUserId" TEXT,
    "lastReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_thread_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inbox_thread_states_spaceId_accountId_contactKey_channel_key" ON "inbox_thread_states"("spaceId", "accountId", "contactKey", "channel");

-- CreateIndex
CREATE INDEX "inbox_thread_states_spaceId_assignedUserId_idx" ON "inbox_thread_states"("spaceId", "assignedUserId");

-- CreateIndex
CREATE INDEX "inbox_thread_states_spaceId_accountId_idx" ON "inbox_thread_states"("spaceId", "accountId");

-- AddForeignKey
ALTER TABLE "inbox_thread_states" ADD CONSTRAINT "inbox_thread_states_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_thread_states" ADD CONSTRAINT "inbox_thread_states_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_thread_states" ADD CONSTRAINT "inbox_thread_states_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_thread_states" ADD CONSTRAINT "inbox_thread_states_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "inbox_thread_states" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inbox_thread_states_tenant ON "inbox_thread_states"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY inbox_thread_states_system ON "inbox_thread_states"
  USING (current_setting('app.rls_bypass', true) = 'on');
