-- Where each person is in the guided onboarding the Orbe leads in chat.
CREATE TABLE IF NOT EXISTS "onboarding_progress" (
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "track" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'pt-BR',
    "current" TEXT,
    "steps" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "onboarding_progress_pkey" PRIMARY KEY ("spaceId", "userId")
);

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'onboarding_progress_spaceId_fkey'
    ) THEN
        ALTER TABLE "onboarding_progress"
            ADD CONSTRAINT "onboarding_progress_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "onboarding_progress" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "onboarding_progress_tenant" ON "onboarding_progress";
CREATE POLICY "onboarding_progress_tenant" ON "onboarding_progress"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "onboarding_progress_system" ON "onboarding_progress";
CREATE POLICY "onboarding_progress_system" ON "onboarding_progress"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
