-- Sole statement so the index builds outside an implicit transaction, without blocking writes.
-- Covers SELECT DISTINCT root ... WHERE emailDomain = ? LIMIT n; without it the planner walks root_idx over the whole table.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_emailDomain_root_idx" ON "cnpj_establishments"("emailDomain", "root") WHERE "emailDomain" IS NOT NULL;
