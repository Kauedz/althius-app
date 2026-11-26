-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_state_openedAt_cnpj_idx" ON "cnpj_establishments"("state", "openedAt" DESC NULLS LAST, "cnpj");
