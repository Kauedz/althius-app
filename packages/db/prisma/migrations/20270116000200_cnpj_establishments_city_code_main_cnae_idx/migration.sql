-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_cityCode_mainCnae_idx" ON "cnpj_establishments"("cityCode", "mainCnae");
