-- A contact's picture, fetched from their LinkedIn profile, and when a lookup was last claimed.
ALTER TABLE "target_contacts" ADD COLUMN "photo" TEXT, ADD COLUMN "photoCheckedAt" TIMESTAMP(3);
