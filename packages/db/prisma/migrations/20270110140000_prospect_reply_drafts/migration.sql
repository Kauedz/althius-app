-- AlterTable
ALTER TABLE "funnel_space_configs"
  ADD COLUMN "prospectReplyMode" TEXT NOT NULL DEFAULT 'suggest',
  ADD COLUMN "prospectReplyEvents" TEXT[] NOT NULL DEFAULT ARRAY['inbound_reply', 'signal_added', 'sequence_no_reply', 'form_submitted', 'meeting_cancelled', 'meeting_no_show']::TEXT[],
  ADD COLUMN "autopilotKillSwitch" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "autopilotKillSwitchAt" TIMESTAMP(3),
  ADD COLUMN "autopilotKillSwitchByUserId" TEXT;

-- AlterTable
ALTER TABLE "funnel_trigger_runs"
  ADD COLUMN "prospectDraftId" TEXT;

-- CreateTable
CREATE TABLE "prospect_reply_drafts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contactId" TEXT,
    "botId" TEXT NOT NULL,
    "routineId" TEXT,
    "funnelEventId" TEXT,
    "eventType" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'suggest',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "channel" TEXT,
    "channelKey" TEXT NOT NULL DEFAULT '__none__',
    "linkedinKind" TEXT NOT NULL DEFAULT 'message',
    "recipientName" TEXT,
    "recipientAddress" TEXT,
    "hasSenderAccount" BOOLEAN NOT NULL DEFAULT false,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "originalBody" TEXT NOT NULL,
    "contextSummary" TEXT,
    "missingDataNote" TEXT,
    "autoReviewDecision" TEXT,
    "autoReviewReason" TEXT,
    "usedModel" BOOLEAN NOT NULL DEFAULT false,
    "modelProvider" TEXT,
    "modelId" TEXT,
    "senderUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedByUserId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "interactionId" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospect_reply_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prospect_reply_drafts_spaceId_idempotencyKey_key" ON "prospect_reply_drafts"("spaceId", "idempotencyKey");

-- CreateIndex (at most one open draft per account + channel in a space)
CREATE UNIQUE INDEX "prospect_reply_drafts_open_account_channel_key"
  ON "prospect_reply_drafts"("spaceId", "accountId", "channelKey")
  WHERE "status" IN ('pending', 'sending');

-- CreateIndex
CREATE INDEX "prospect_reply_drafts_spaceId_status_createdAt_idx" ON "prospect_reply_drafts"("spaceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "prospect_reply_drafts_spaceId_accountId_status_idx" ON "prospect_reply_drafts"("spaceId", "accountId", "status");

-- CreateIndex
CREATE INDEX "prospect_reply_drafts_spaceId_mode_status_sentAt_idx" ON "prospect_reply_drafts"("spaceId", "mode", "status", "sentAt");

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "routines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_funnelEventId_fkey" FOREIGN KEY ("funnelEventId") REFERENCES "funnel_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prospect_reply_drafts" ADD CONSTRAINT "prospect_reply_drafts_rejectedByUserId_fkey" FOREIGN KEY ("rejectedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "prospect_reply_drafts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY prospect_reply_drafts_tenant ON "prospect_reply_drafts"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY prospect_reply_drafts_system ON "prospect_reply_drafts"
  USING (current_setting('app.rls_bypass', true) = 'on');
