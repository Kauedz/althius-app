-- Map pins by CEP: the box's CEPs find their establishments directly (about 225 MB, deduplicated keys).
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_establishments_postalCode_idx" ON "cnpj_establishments"("postalCode");
