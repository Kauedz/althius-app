-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_emailDomain_idx" ON "cnpj_establishments"("emailDomain") WHERE "emailDomain" IS NOT NULL;
