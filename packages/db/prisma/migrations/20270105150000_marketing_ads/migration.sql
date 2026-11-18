-- Additive migration for read-only Ads Dashboard (Meta Ads, Google Ads, LinkedIn Ads)
CREATE TABLE "ad_accounts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "status" TEXT NOT NULL DEFAULT 'connected',
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "connectionId" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ad_campaigns" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "externalCampaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'unknown',
    "objective" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ad_metrics_daily" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "spendMicros" BIGINT NOT NULL DEFAULT 0,
    "impressions" BIGINT NOT NULL DEFAULT 0,
    "clicks" BIGINT NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_metrics_daily_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ad_sync_runs" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "fromDate" TEXT NOT NULL,
    "toDate" TEXT NOT NULL,
    "rowsUpserted" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ad_sync_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ad_accounts_spaceId_platform_externalAccountId_key" ON "ad_accounts"("spaceId", "platform", "externalAccountId");
CREATE INDEX "ad_accounts_spaceId_platform_selected_idx" ON "ad_accounts"("spaceId", "platform", "selected");

CREATE UNIQUE INDEX "ad_campaigns_adAccountId_externalCampaignId_key" ON "ad_campaigns"("adAccountId", "externalCampaignId");
CREATE INDEX "ad_campaigns_spaceId_adAccountId_idx" ON "ad_campaigns"("spaceId", "adAccountId");

CREATE UNIQUE INDEX "ad_metrics_daily_campaignId_date_key" ON "ad_metrics_daily"("campaignId", "date");
CREATE INDEX "ad_metrics_daily_spaceId_date_idx" ON "ad_metrics_daily"("spaceId", "date");
CREATE INDEX "ad_metrics_daily_adAccountId_date_idx" ON "ad_metrics_daily"("adAccountId", "date");

CREATE INDEX "ad_sync_runs_spaceId_adAccountId_startedAt_idx" ON "ad_sync_runs"("spaceId", "adAccountId", "startedAt");

ALTER TABLE "ad_accounts" ADD CONSTRAINT "ad_accounts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_adAccountId_fkey" FOREIGN KEY ("adAccountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_metrics_daily" ADD CONSTRAINT "ad_metrics_daily_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_metrics_daily" ADD CONSTRAINT "ad_metrics_daily_adAccountId_fkey" FOREIGN KEY ("adAccountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_metrics_daily" ADD CONSTRAINT "ad_metrics_daily_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ad_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_sync_runs" ADD CONSTRAINT "ad_sync_runs_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ad_sync_runs" ADD CONSTRAINT "ad_sync_runs_adAccountId_fkey" FOREIGN KEY ("adAccountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security matching 20261021140000_row_level_security
ALTER TABLE "ad_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_accounts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ad_accounts_tenant" ON "ad_accounts"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "ad_accounts_system" ON "ad_accounts"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "ad_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_campaigns" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ad_campaigns_tenant" ON "ad_campaigns"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "ad_campaigns_system" ON "ad_campaigns"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "ad_metrics_daily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_metrics_daily" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ad_metrics_daily_tenant" ON "ad_metrics_daily"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "ad_metrics_daily_system" ON "ad_metrics_daily"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "ad_sync_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_sync_runs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ad_sync_runs_tenant" ON "ad_sync_runs"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "ad_sync_runs_system" ON "ad_sync_runs"
  USING (current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK (current_setting('app.rls_bypass', true) = 'on');
