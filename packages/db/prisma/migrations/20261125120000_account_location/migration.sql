-- Where an account is: address, CEP and coordinates, all optional.
ALTER TABLE "target_accounts" ADD COLUMN "location" JSONB;
