-- One-to-one chats a bridge opened for an Althius user without Althius asking, kept until tied to a contact. Rooms
-- carry no space; only the system side (the appservice endpoint and the worker) reads and writes them.
CREATE TABLE "matrix_portals" (
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "personMxid" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matrix_portals_pkey" PRIMARY KEY ("roomId")
);

CREATE INDEX "matrix_portals_userId_idx" ON "matrix_portals"("userId");

ALTER TABLE "matrix_portals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "matrix_portals_system" ON "matrix_portals" USING (current_setting('app.rls_bypass', true) = 'on');

-- Who a contact is on a bridged network, learned when a LinkedIn invitation went out to them.
CREATE TABLE "matrix_people" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "personMxid" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matrix_people_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "matrix_people_userId_personMxid_key" ON "matrix_people"("userId", "personMxid");
CREATE INDEX "matrix_people_spaceId_idx" ON "matrix_people"("spaceId");
ALTER TABLE "matrix_people" ADD CONSTRAINT "matrix_people_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "matrix_people" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "matrix_people_system" ON "matrix_people" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "matrix_people_tenant" ON "matrix_people" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
