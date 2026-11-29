-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_emailDomain_trgm_idx" ON "cnpj_establishments" USING gin (lower("emailDomain") gin_trgm_ops) WHERE "emailDomain" IS NOT NULL;
