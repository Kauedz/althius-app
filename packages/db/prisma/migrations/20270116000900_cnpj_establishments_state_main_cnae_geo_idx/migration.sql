-- Sole statement so the index builds outside an implicit transaction. Carries city and CEP so state maps read coordinates without the table.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_state_mainCnae_geo_idx" ON "cnpj_establishments"("state", "mainCnae", "openedAt" DESC NULLS LAST, "cnpj") INCLUDE ("cityCode", "postalCode");
