-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_openedAt_cnpj_idx" ON "cnpj_establishments"("openedAt" DESC NULLS LAST, "cnpj");
