-- The partner's CPF/CNPJ as the Receita publishes it (CPF already masked, e.g. ***123456**) and the Receita age band (0-9).
ALTER TABLE "cnpj_partners" ADD COLUMN IF NOT EXISTS "document" TEXT;
ALTER TABLE "cnpj_partners" ADD COLUMN IF NOT EXISTS "ageBand" TEXT;
