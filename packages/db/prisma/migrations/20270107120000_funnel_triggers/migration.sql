-- AlterTable
ALTER TABLE "routines" ADD COLUMN "funnelTrigger" JSONB;

-- CreateTable
CREATE TABLE "funnel_space_configs" (
    "spaceId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "autopilotSendEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "funnel_space_configs_pkey" PRIMARY KEY ("spaceId")
);

-- CreateTable
CREATE TABLE "funnel_events" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funnel_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funnel_trigger_runs" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "routineId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "playbookId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "generatedApproval" BOOLEAN NOT NULL DEFAULT false,
    "usedModel" BOOLEAN NOT NULL DEFAULT false,
    "approvalKind" TEXT,
    "sequenceId" TEXT,
    "runId" TEXT,
    "messageId" TEXT,
    "summary" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "funnel_trigger_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "funnel_events_spaceId_idempotencyKey_key" ON "funnel_events"("spaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "funnel_events_processedAt_occurredAt_idx" ON "funnel_events"("processedAt", "occurredAt");

-- CreateIndex
CREATE INDEX "funnel_events_spaceId_accountId_occurredAt_idx" ON "funnel_events"("spaceId", "accountId", "occurredAt");

-- CreateIndex
CREATE INDEX "funnel_events_spaceId_eventType_occurredAt_idx" ON "funnel_events"("spaceId", "eventType", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "funnel_trigger_runs_routineId_eventId_key" ON "funnel_trigger_runs"("routineId", "eventId");

-- CreateIndex
CREATE INDEX "funnel_trigger_runs_spaceId_createdAt_idx" ON "funnel_trigger_runs"("spaceId", "createdAt");

-- CreateIndex
CREATE INDEX "funnel_trigger_runs_spaceId_routineId_createdAt_idx" ON "funnel_trigger_runs"("spaceId", "routineId", "createdAt");

-- CreateIndex
CREATE INDEX "funnel_trigger_runs_spaceId_accountId_playbookId_status_idx" ON "funnel_trigger_runs"("spaceId", "accountId", "playbookId", "status");

-- AddForeignKey
ALTER TABLE "funnel_space_configs" ADD CONSTRAINT "funnel_space_configs_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_trigger_runs" ADD CONSTRAINT "funnel_trigger_runs_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_trigger_runs" ADD CONSTRAINT "funnel_trigger_runs_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "routines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_trigger_runs" ADD CONSTRAINT "funnel_trigger_runs_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "funnel_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_trigger_runs" ADD CONSTRAINT "funnel_trigger_runs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "funnel_space_configs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY funnel_space_configs_tenant ON "funnel_space_configs"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY funnel_space_configs_system ON "funnel_space_configs"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "funnel_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY funnel_events_tenant ON "funnel_events"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY funnel_events_system ON "funnel_events"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "funnel_trigger_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY funnel_trigger_runs_tenant ON "funnel_trigger_runs"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY funnel_trigger_runs_system ON "funnel_trigger_runs"
  USING (current_setting('app.rls_bypass', true) = 'on');
