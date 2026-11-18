-- Nullable email domain extracted from Federal Revenue establishment field 27 (safe alongside prior release).
ALTER TABLE "cnpj_establishments" ADD COLUMN "emailDomain" TEXT;
