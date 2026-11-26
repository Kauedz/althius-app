-- Resume a partial Meta Ad Library index without re-pulling finished keywords.
ALTER TABLE "meta_ad_library_index_runs" ADD COLUMN IF NOT EXISTS "completedKeywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- The current contabilidade build already finished these four terms.
UPDATE "meta_ad_library_index_runs"
SET "completedKeywords" = ARRAY['contabilidade online', 'contabilidade', 'escritório contábil', 'contador']
WHERE segment = 'contabilidade'
  AND status IN ('partial', 'succeeded')
  AND "completedKeywords" = ARRAY[]::TEXT[]
  AND "pagesSeen" > 0;

-- Cached Receita pools (CNAE + UF / national), so Discovery can join without a 1–3 min scan each search.
CREATE TABLE "receita_pool_cache" (
    "id" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "segment" TEXT,
    "state" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "itemsJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receita_pool_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "receita_pool_cache_cacheKey_key" ON "receita_pool_cache" ("cacheKey");
CREATE INDEX "receita_pool_cache_expiresAt_idx" ON "receita_pool_cache" ("expiresAt");
