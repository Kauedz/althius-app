-- Sole statement so the index builds outside an implicit transaction, without blocking writes. Pessoas name search: words of the folded name.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_partners_nameKey_fts_idx" ON "cnpj_partners" USING gin (to_tsvector('simple', "nameKey"));
