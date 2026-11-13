-- When a company was won. Apart from the stage, so a won account can also be In CRM. Adding it is safe for the
-- previous release, which never reads or writes it.
ALTER TABLE "target_accounts" ADD COLUMN "wonAt" TIMESTAMP(3);

CREATE INDEX "target_accounts_spaceId_wonAt_idx" ON "target_accounts"("spaceId", "wonAt");
