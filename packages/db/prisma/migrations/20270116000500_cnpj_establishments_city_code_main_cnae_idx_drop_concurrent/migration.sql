-- Sole statement so DROP INDEX CONCURRENTLY runs outside an implicit transaction. The index before it covers these columns.
DROP INDEX CONCURRENTLY IF EXISTS "cnpj_establishments_cityCode_mainCnae_idx";
