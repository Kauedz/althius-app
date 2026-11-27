-- Sole statement so DROP INDEX CONCURRENTLY runs outside an implicit transaction. Replaced by the geo index before it.
DROP INDEX CONCURRENTLY IF EXISTS "cnpj_establishments_cityCode_mainCnae_openedAt_idx";
