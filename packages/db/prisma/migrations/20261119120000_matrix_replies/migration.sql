-- Additive: the previous release never reads these tables.
CREATE TABLE "matrix_chats" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "roomId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matrix_chats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "matrix_chats_roomId_key" ON "matrix_chats"("roomId");
CREATE INDEX "matrix_chats_spaceId_idx" ON "matrix_chats"("spaceId");
ALTER TABLE "matrix_chats" ADD CONSTRAINT "matrix_chats_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same tenant and system policies as the other space-scoped tables (20261022120000).
ALTER TABLE "matrix_chats" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "matrix_chats_system" ON "matrix_chats" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "matrix_chats_tenant" ON "matrix_chats" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

-- Matrix events carry no space; only the system side (the appservice endpoint) reads and writes them.
CREATE TABLE "matrix_events_seen" (
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matrix_events_seen_pkey" PRIMARY KEY ("eventId")
);

ALTER TABLE "matrix_events_seen" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "matrix_events_seen_system" ON "matrix_events_seen" USING (current_setting('app.rls_bypass', true) = 'on');
