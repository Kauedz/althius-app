-- CreateTable: marketing_channels
CREATE TABLE "marketing_channels" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "accountLabel" TEXT NOT NULL,
    "externalAccountId" TEXT,
    "connectionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "dailyLimit" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable: content_posts
CREATE TABLE "content_posts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "channelId" TEXT,
    "platform" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'post',
    "title" TEXT,
    "caption" TEXT NOT NULL,
    "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduledAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "externalPostId" TEXT,
    "externalUrl" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedHash" TEXT,
    "proposedByBotId" TEXT,
    "createdByUserId" TEXT,
    "lastError" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable: content_assets
CREATE TABLE "content_assets" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "artifactId" TEXT,
    "url" TEXT,
    "mimeType" TEXT NOT NULL DEFAULT 'image/jpeg',
    "order" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_channels_spaceId_platform_idx" ON "marketing_channels"("spaceId", "platform");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_channels_spaceId_platform_externalAccountId_key" ON "marketing_channels"("spaceId", "platform", "externalAccountId");

-- CreateIndex
CREATE INDEX "content_posts_spaceId_status_scheduledAt_idx" ON "content_posts"("spaceId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "content_posts_status_scheduledAt_idx" ON "content_posts"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "content_posts_leaseUntil_idx" ON "content_posts"("leaseUntil");

-- CreateIndex
CREATE INDEX "content_assets_postId_order_idx" ON "content_assets"("postId", "order");

-- CreateIndex
CREATE INDEX "content_assets_spaceId_idx" ON "content_assets"("spaceId");

-- AddForeignKey
ALTER TABLE "marketing_channels" ADD CONSTRAINT "marketing_channels_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_posts" ADD CONSTRAINT "content_posts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_posts" ADD CONSTRAINT "content_posts_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "marketing_channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_postId_fkey" FOREIGN KEY ("postId") REFERENCES "content_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "marketing_channels" ENABLE ROW LEVEL SECURITY;
CREATE POLICY marketing_channels_tenant ON "marketing_channels"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY marketing_channels_system ON "marketing_channels"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "content_posts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY content_posts_tenant ON "content_posts"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY content_posts_system ON "content_posts"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "content_assets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY content_assets_tenant ON "content_assets"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY content_assets_system ON "content_assets"
  USING (current_setting('app.rls_bypass', true) = 'on');
