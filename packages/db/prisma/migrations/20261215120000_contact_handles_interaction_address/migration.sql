-- Additive only. A contact can have more than one phone, e-mail or LinkedIn; the columns on
-- target_contacts stay the primary ones, these rows are the others. An interaction keeps the
-- address it used and where it came from, so "open" opens that very conversation.

-- CreateTable
CREATE TABLE "target_contact_handles" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "target_contact_handles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "target_contact_handles_contactId_kind_value_key" ON "target_contact_handles"("contactId", "kind", "value");
CREATE INDEX "target_contact_handles_spaceId_idx" ON "target_contact_handles"("spaceId");

ALTER TABLE "target_contact_handles" ADD CONSTRAINT "target_contact_handles_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "target_contact_handles" ADD CONSTRAINT "target_contact_handles_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "target_contact_handles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "target_contact_handles_system" ON "target_contact_handles" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "target_contact_handles_tenant" ON "target_contact_handles" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

-- AlterTable
ALTER TABLE "target_interactions" ADD COLUMN "address" TEXT;
ALTER TABLE "target_interactions" ADD COLUMN "origin" TEXT;

-- A bridged chat keeps the channel and address it talks on, so a reply that comes in is recorded with them.
ALTER TABLE "matrix_chats" ADD COLUMN "channel" TEXT;
ALTER TABLE "matrix_chats" ADD COLUMN "address" TEXT;
