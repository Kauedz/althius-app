-- Additive: the previous release never reads this table.
CREATE TABLE "sender_accounts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "unipileAccountId" TEXT,
    "attemptId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "connectedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sender_accounts_unipileAccountId_key" ON "sender_accounts"("unipileAccountId");
CREATE UNIQUE INDEX "sender_accounts_attemptId_key" ON "sender_accounts"("attemptId");
CREATE INDEX "sender_accounts_spaceId_userId_channel_idx" ON "sender_accounts"("spaceId", "userId", "channel");

ALTER TABLE "sender_accounts" ADD CONSTRAINT "sender_accounts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_accounts" ADD CONSTRAINT "sender_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same tenant and system policies as the other space-scoped tables (20261022120000).
ALTER TABLE "sender_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sender_accounts_system" ON "sender_accounts" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "sender_accounts_tenant" ON "sender_accounts" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
