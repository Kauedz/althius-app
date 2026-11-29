-- Additive: the profiles a person set or removed by hand on an account (safe alongside the previous release).
ALTER TABLE "target_accounts" ADD COLUMN IF NOT EXISTS "socialLinks" JSONB;
