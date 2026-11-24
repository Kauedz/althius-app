-- CreateTable
CREATE TABLE "interaction_call_analyses" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "interactionId" TEXT NOT NULL,
    "audioRef" TEXT,
    "transcriptStatus" TEXT NOT NULL DEFAULT 'pending',
    "transcript" TEXT,
    "transcriptError" TEXT,
    "transcribedAt" TIMESTAMP(3),
    "summaryStatus" TEXT NOT NULL DEFAULT 'pending',
    "summary" TEXT,
    "actionItems" JSONB NOT NULL DEFAULT '[]',
    "suggestedNote" TEXT,
    "suggestedNextStep" TEXT,
    "meetingAgreed" BOOLEAN,
    "followUpDraft" JSONB,
    "followUpSequenceId" TEXT,
    "summaryError" TEXT,
    "summaryModel" TEXT,
    "summarizedAt" TIMESTAMP(3),
    "noteStatus" TEXT NOT NULL DEFAULT 'pending',
    "acceptedNoteId" TEXT,
    "requestedByUserId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interaction_call_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "interaction_call_analyses_interactionId_key" ON "interaction_call_analyses"("interactionId");

-- CreateIndex
CREATE INDEX "interaction_call_analyses_spaceId_accountId_idx" ON "interaction_call_analyses"("spaceId", "accountId");

-- CreateIndex
CREATE INDEX "interaction_call_analyses_transcriptStatus_summaryStatus_up_idx" ON "interaction_call_analyses"("transcriptStatus", "summaryStatus", "updatedAt");

-- AddForeignKey
ALTER TABLE "interaction_call_analyses" ADD CONSTRAINT "interaction_call_analyses_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interaction_call_analyses" ADD CONSTRAINT "interaction_call_analyses_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interaction_call_analyses" ADD CONSTRAINT "interaction_call_analyses_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "target_interactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "interaction_call_analyses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY interaction_call_analyses_tenant ON "interaction_call_analyses"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY interaction_call_analyses_system ON "interaction_call_analyses"
  USING (current_setting('app.rls_bypass', true) = 'on');
