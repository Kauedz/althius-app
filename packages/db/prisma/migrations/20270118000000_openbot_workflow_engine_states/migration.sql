-- W2e: per-space snapshot of the SQLite database of the workflow engine cloned from OpenBot.
-- Additive only. Row-level security by space, same policies as automation_runs.
CREATE TABLE IF NOT EXISTS "openbot_workflow_engine_states" (
    "spaceId" TEXT NOT NULL,
    "snapshot" BYTEA NOT NULL,
    "links" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "lockOwner" TEXT,
    "lockUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "openbot_workflow_engine_states_pkey" PRIMARY KEY ("spaceId")
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'openbot_workflow_engine_states_spaceId_fkey'
    ) THEN
        ALTER TABLE "openbot_workflow_engine_states"
            ADD CONSTRAINT "openbot_workflow_engine_states_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "openbot_workflow_engine_states" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "openbot_workflow_engine_states_tenant" ON "openbot_workflow_engine_states";
CREATE POLICY "openbot_workflow_engine_states_tenant" ON "openbot_workflow_engine_states"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "openbot_workflow_engine_states_system" ON "openbot_workflow_engine_states";
CREATE POLICY "openbot_workflow_engine_states_system" ON "openbot_workflow_engine_states"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');