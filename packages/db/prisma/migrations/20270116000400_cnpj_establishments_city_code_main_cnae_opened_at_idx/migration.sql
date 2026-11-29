-- Sole statement so the index builds outside an implicit transaction, without blocking writes. City + main CNAE pages walk it newest first.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_cityCode_mainCnae_openedAt_idx" ON "cnpj_establishments"("cityCode", "mainCnae", "openedAt" DESC NULLS LAST, "cnpj") INCLUDE ("state");
