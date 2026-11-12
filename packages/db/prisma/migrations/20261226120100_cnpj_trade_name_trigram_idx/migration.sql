-- Sole statement so the index builds outside an implicit transaction, without blocking writes. Until it is built and valid
-- Discovery does not look names up in a city with no activity chosen. Additive: older code does not use it.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_tradeName_trgm_idx" ON "cnpj_establishments" USING GIN ("tradeName" gin_trgm_ops);
