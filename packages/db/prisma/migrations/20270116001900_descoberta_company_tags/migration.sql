-- Workspace-scoped company tags on Descoberta, persisted on the server with row-level security.
CREATE TABLE IF NOT EXISTS "descoberta_company_tags" (
    "spaceId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "descoberta_company_tags_pkey" PRIMARY KEY ("spaceId", "cnpj", "tag")
);

CREATE INDEX IF NOT EXISTS "descoberta_company_tags_spaceId_tag_idx"
    ON "descoberta_company_tags"("spaceId", "tag");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'descoberta_company_tags_spaceId_fkey'
    ) THEN
        ALTER TABLE "descoberta_company_tags"
            ADD CONSTRAINT "descoberta_company_tags_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "descoberta_company_tags" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "descoberta_company_tags_tenant" ON "descoberta_company_tags";
CREATE POLICY "descoberta_company_tags_tenant" ON "descoberta_company_tags"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "descoberta_company_tags_system" ON "descoberta_company_tags";
CREATE POLICY "descoberta_company_tags_system" ON "descoberta_company_tags"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
