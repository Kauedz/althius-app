-- Sole statement so the index builds outside an implicit transaction. Carries the CEP so map, radar and corridor read coordinates without the table.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_cityCode_mainCnae_geo_idx" ON "cnpj_establishments"("cityCode", "mainCnae", "openedAt" DESC NULLS LAST, "cnpj") INCLUDE ("state", "postalCode");
