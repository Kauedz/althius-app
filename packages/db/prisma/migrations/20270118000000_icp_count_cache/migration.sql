-- Additive migration (zero-downtime safe): short-lived ICP/TAM preview count cache
-- scoped to each workspace with Row-Level Security.

CREATE TABLE IF NOT EXISTS "icp_count_cache" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "criteriaHash" TEXT NOT NULL,
    "icpId" TEXT,
    "icpVersion" INTEGER,
    "tam" INTEGER NOT NULL,
    "icp" INTEGER NOT NULL,
    "excluded" INTEGER NOT NULL,
    "exact" BOOLEAN NOT NULL DEFAULT false,
    "sample" JSONB NOT NULL DEFAULT '[]',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "icp_count_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "icp_count_cache_spaceId_criteriaHash_key"
    ON "icp_count_cache"("spaceId", "criteriaHash");
CREATE INDEX IF NOT EXISTS "icp_count_cache_spaceId_expiresAt_idx"
    ON "icp_count_cache"("spaceId", "expiresAt");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'icp_count_cache_spaceId_fkey'
    ) THEN
        ALTER TABLE "icp_count_cache"
            ADD CONSTRAINT "icp_count_cache_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "icp_count_cache" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "icp_count_cache_tenant" ON "icp_count_cache";
CREATE POLICY "icp_count_cache_tenant" ON "icp_count_cache"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "icp_count_cache_system" ON "icp_count_cache";
CREATE POLICY "icp_count_cache_system" ON "icp_count_cache"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
