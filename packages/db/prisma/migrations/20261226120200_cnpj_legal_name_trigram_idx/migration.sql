-- Sole statement so the index builds outside an implicit transaction, without blocking writes. Additive: older code does not use it.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_companies_legalName_trgm_idx" ON "cnpj_companies" USING GIN ("legalName" gin_trgm_ops);
