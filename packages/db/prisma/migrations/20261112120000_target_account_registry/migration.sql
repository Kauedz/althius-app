-- Additive: nullable columns, so the previous release keeps working.
ALTER TABLE "target_accounts" ADD COLUMN "legalIdentifier" TEXT;
ALTER TABLE "target_accounts" ADD COLUMN "registryData" JSONB;
