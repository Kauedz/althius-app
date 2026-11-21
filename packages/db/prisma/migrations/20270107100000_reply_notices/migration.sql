-- CreateTable
CREATE TABLE "contact_watches" (
    "userId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "watching" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_watches_pkey" PRIMARY KEY ("userId","contactId")
);

-- CreateTable
CREATE TABLE "reply_notices" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "interactionId" TEXT NOT NULL,
    "pushedAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reply_notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contact_watches_contactId_idx" ON "contact_watches"("contactId");

-- CreateIndex
CREATE INDEX "contact_watches_spaceId_idx" ON "contact_watches"("spaceId");

-- CreateIndex
CREATE INDEX "reply_notices_userId_spaceId_readAt_idx" ON "reply_notices"("userId", "spaceId", "readAt");

-- CreateIndex
CREATE INDEX "reply_notices_spaceId_idx" ON "reply_notices"("spaceId");

-- CreateIndex
CREATE UNIQUE INDEX "reply_notices_userId_interactionId_key" ON "reply_notices"("userId", "interactionId");

-- AddForeignKey
ALTER TABLE "contact_watches" ADD CONSTRAINT "contact_watches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_watches" ADD CONSTRAINT "contact_watches_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_watches" ADD CONSTRAINT "contact_watches_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notices" ADD CONSTRAINT "reply_notices_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notices" ADD CONSTRAINT "reply_notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notices" ADD CONSTRAINT "reply_notices_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notices" ADD CONSTRAINT "reply_notices_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notices" ADD CONSTRAINT "reply_notices_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "target_interactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-Level Security
ALTER TABLE "contact_watches" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contact_watches_tenant ON "contact_watches"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY contact_watches_system ON "contact_watches"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "reply_notices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY reply_notices_tenant ON "reply_notices"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY reply_notices_system ON "reply_notices"
  USING (current_setting('app.rls_bypass', true) = 'on');
