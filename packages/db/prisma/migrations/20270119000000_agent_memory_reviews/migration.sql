-- Background memory review (ported from OpenBot memory-review): one cursor per thread.
CREATE TABLE IF NOT EXISTS "agent_memory_reviews" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reviewedUpToSeq" INTEGER NOT NULL DEFAULT -1,
    "pendingTurns" INTEGER NOT NULL DEFAULT 0,
    "lastReviewedAt" TIMESTAMP(3),
    "lastChanges" JSONB NOT NULL DEFAULT '[]',
    "pendingSkillSuggestion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_memory_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "agent_memory_reviews_threadId_key"
    ON "agent_memory_reviews"("threadId");
CREATE INDEX IF NOT EXISTS "agent_memory_reviews_spaceId_botId_idx"
    ON "agent_memory_reviews"("spaceId", "botId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'agent_memory_reviews_spaceId_fkey'
    ) THEN
        ALTER TABLE "agent_memory_reviews"
            ADD CONSTRAINT "agent_memory_reviews_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "agent_memory_reviews" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_memory_reviews_tenant" ON "agent_memory_reviews";
CREATE POLICY "agent_memory_reviews_tenant" ON "agent_memory_reviews"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "agent_memory_reviews_system" ON "agent_memory_reviews";
CREATE POLICY "agent_memory_reviews_system" ON "agent_memory_reviews"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
