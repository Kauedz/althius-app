-- Additive migration (zero-downtime safe): workspace-isolated agent search audit logs
-- and Hermes-style structured long-term memory facts.

CREATE TABLE IF NOT EXISTS "agent_search_logs" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "botId" TEXT,
    "threadId" TEXT,
    "runId" TEXT,
    "accountId" TEXT,
    "signalTypeId" TEXT,
    "toolName" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "strategy" TEXT,
    "source" TEXT,
    "resultCount" INTEGER NOT NULL DEFAULT 0,
    "urlsVisited" JSONB NOT NULL DEFAULT '[]',
    "snippets" JSONB NOT NULL DEFAULT '[]',
    "outcome" TEXT NOT NULL,
    "discardReason" TEXT,
    "usefulFacts" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_search_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "agent_search_logs_spaceId_createdAt_idx"
    ON "agent_search_logs"("spaceId", "createdAt");
CREATE INDEX IF NOT EXISTS "agent_search_logs_spaceId_accountId_createdAt_idx"
    ON "agent_search_logs"("spaceId", "accountId", "createdAt");
CREATE INDEX IF NOT EXISTS "agent_search_logs_spaceId_threadId_createdAt_idx"
    ON "agent_search_logs"("spaceId", "threadId", "createdAt");
CREATE INDEX IF NOT EXISTS "agent_search_logs_spaceId_runId_idx"
    ON "agent_search_logs"("spaceId", "runId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'agent_search_logs_spaceId_fkey'
    ) THEN
        ALTER TABLE "agent_search_logs"
            ADD CONSTRAINT "agent_search_logs_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "agent_search_logs" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_search_logs_tenant" ON "agent_search_logs";
CREATE POLICY "agent_search_logs_tenant" ON "agent_search_logs"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "agent_search_logs_system" ON "agent_search_logs";
CREATE POLICY "agent_search_logs_system" ON "agent_search_logs"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "agent_memory_facts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "source" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_memory_facts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "agent_memory_facts_spaceId_scope_scopeId_key_key"
    ON "agent_memory_facts"("spaceId", "scope", "scopeId", "key");
CREATE INDEX IF NOT EXISTS "agent_memory_facts_spaceId_scope_scopeId_idx"
    ON "agent_memory_facts"("spaceId", "scope", "scopeId");
CREATE INDEX IF NOT EXISTS "agent_memory_facts_spaceId_updatedAt_idx"
    ON "agent_memory_facts"("spaceId", "updatedAt");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'agent_memory_facts_spaceId_fkey'
    ) THEN
        ALTER TABLE "agent_memory_facts"
            ADD CONSTRAINT "agent_memory_facts_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "agent_memory_facts" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_memory_facts_tenant" ON "agent_memory_facts";
CREATE POLICY "agent_memory_facts_tenant" ON "agent_memory_facts"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "agent_memory_facts_system" ON "agent_memory_facts";
CREATE POLICY "agent_memory_facts_system" ON "agent_memory_facts"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
