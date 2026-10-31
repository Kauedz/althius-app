-- Additive: nullable columns, so the previous release keeps working.
ALTER TABLE "target_contacts" ADD COLUMN "committeeRole" TEXT;
ALTER TABLE "target_contacts" ADD COLUMN "committeeStatus" TEXT;
