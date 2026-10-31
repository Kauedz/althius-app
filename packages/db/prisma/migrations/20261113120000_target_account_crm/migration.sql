-- Additive: nullable columns, so the previous release keeps working.
ALTER TABLE "target_accounts" ADD COLUMN "crmName" TEXT;
ALTER TABLE "target_accounts" ADD COLUMN "crmUrl" TEXT;
ALTER TABLE "target_accounts" ADD COLUMN "sentToCrmAt" TIMESTAMP(3);
