-- Additive migration (zero-downtime safe): visual automation workflows, DAG run/step traces,
-- and user-defined custom signal definitions with full workspace Row-Level Security.

CREATE TABLE IF NOT EXISTS "automation_workflows" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "folder" TEXT,
    "defaultBotId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "graph" JSONB NOT NULL DEFAULT '{"version":1,"nodes":[],"edges":[]}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "crons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "nextRunAt" TIMESTAMP(3),
    "triggerKinds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "webhookSecretHash" TEXT,
    "createdByUserId" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_workflows_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "automation_workflows_spaceId_updatedAt_idx"
    ON "automation_workflows"("spaceId", "updatedAt");
CREATE INDEX IF NOT EXISTS "automation_workflows_active_nextRunAt_idx"
    ON "automation_workflows"("active", "nextRunAt");
CREATE INDEX IF NOT EXISTS "automation_workflows_spaceId_active_idx"
    ON "automation_workflows"("spaceId", "active");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'automation_workflows_spaceId_fkey'
    ) THEN
        ALTER TABLE "automation_workflows"
            ADD CONSTRAINT "automation_workflows_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "automation_workflows" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_workflows_tenant" ON "automation_workflows";
CREATE POLICY "automation_workflows_tenant" ON "automation_workflows"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "automation_workflows_system" ON "automation_workflows";
CREATE POLICY "automation_workflows_system" ON "automation_workflows"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "automation_runs" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "triggerNodeId" TEXT,
    "triggerType" TEXT NOT NULL DEFAULT 'manual',
    "triggerPayload" JSONB,
    "startedFromNodeId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "approvalId" TEXT,
    "leaseOwner" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "totalCostMicros" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "automation_runs_spaceId_workflowId_createdAt_idx"
    ON "automation_runs"("spaceId", "workflowId", "createdAt");
CREATE INDEX IF NOT EXISTS "automation_runs_spaceId_status_createdAt_idx"
    ON "automation_runs"("spaceId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "automation_runs_status_leaseUntil_idx"
    ON "automation_runs"("status", "leaseUntil");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'automation_runs_spaceId_fkey'
    ) THEN
        ALTER TABLE "automation_runs"
            ADD CONSTRAINT "automation_runs_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'automation_runs_workflowId_fkey'
    ) THEN
        ALTER TABLE "automation_runs"
            ADD CONSTRAINT "automation_runs_workflowId_fkey"
            FOREIGN KEY ("workflowId") REFERENCES "automation_workflows"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "automation_runs" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_runs_tenant" ON "automation_runs";
CREATE POLICY "automation_runs_tenant" ON "automation_runs"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "automation_runs_system" ON "automation_runs";
CREATE POLICY "automation_runs_system" ON "automation_runs"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "automation_step_runs" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "nodeKind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "input" JSONB,
    "output" JSONB,
    "artifacts" JSONB NOT NULL DEFAULT '[]',
    "branchTaken" TEXT,
    "durationMs" INTEGER,
    "costMicros" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_step_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "automation_step_runs_runId_nodeId_key"
    ON "automation_step_runs"("runId", "nodeId");
CREATE INDEX IF NOT EXISTS "automation_step_runs_spaceId_runId_idx"
    ON "automation_step_runs"("spaceId", "runId");
CREATE INDEX IF NOT EXISTS "automation_step_runs_spaceId_nodeId_finishedAt_idx"
    ON "automation_step_runs"("spaceId", "nodeId", "finishedAt");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'automation_step_runs_spaceId_fkey'
    ) THEN
        ALTER TABLE "automation_step_runs"
            ADD CONSTRAINT "automation_step_runs_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'automation_step_runs_runId_fkey'
    ) THEN
        ALTER TABLE "automation_step_runs"
            ADD CONSTRAINT "automation_step_runs_runId_fkey"
            FOREIGN KEY ("runId") REFERENCES "automation_runs"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "automation_step_runs" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_step_runs_tenant" ON "automation_step_runs";
CREATE POLICY "automation_step_runs_tenant" ON "automation_step_runs"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "automation_step_runs_system" ON "automation_step_runs";
CREATE POLICY "automation_step_runs_system" ON "automation_step_runs"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "custom_signal_definitions" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sources" TEXT[] NOT NULL DEFAULT ARRAY['open_web']::TEXT[],
    "keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "rubricPrompt" TEXT NOT NULL DEFAULT '',
    "watchUrl" TEXT,
    "scheduleCron" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "workflowId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_signal_definitions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "custom_signal_definitions_spaceId_active_idx"
    ON "custom_signal_definitions"("spaceId", "active");
CREATE INDEX IF NOT EXISTS "custom_signal_definitions_spaceId_updatedAt_idx"
    ON "custom_signal_definitions"("spaceId", "updatedAt");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'custom_signal_definitions_spaceId_fkey'
    ) THEN
        ALTER TABLE "custom_signal_definitions"
            ADD CONSTRAINT "custom_signal_definitions_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'custom_signal_definitions_workflowId_fkey'
    ) THEN
        ALTER TABLE "custom_signal_definitions"
            ADD CONSTRAINT "custom_signal_definitions_workflowId_fkey"
            FOREIGN KEY ("workflowId") REFERENCES "automation_workflows"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "custom_signal_definitions" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "custom_signal_definitions_tenant" ON "custom_signal_definitions";
CREATE POLICY "custom_signal_definitions_tenant" ON "custom_signal_definitions"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "custom_signal_definitions_system" ON "custom_signal_definitions";
CREATE POLICY "custom_signal_definitions_system" ON "custom_signal_definitions"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
