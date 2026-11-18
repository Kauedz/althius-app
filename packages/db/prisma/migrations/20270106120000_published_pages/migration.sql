-- CreateTable: published_pages
CREATE TABLE "published_pages" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "artifactId" TEXT,
    "storageKey" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "access" TEXT NOT NULL DEFAULT 'link',
    "status" TEXT NOT NULL DEFAULT 'live',
    "fileCount" INTEGER NOT NULL DEFAULT 1,
    "totalBytes" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unpublishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "published_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "published_pages_slug_key" ON "published_pages"("slug");

-- CreateIndex
CREATE INDEX "published_pages_spaceId_status_publishedAt_idx" ON "published_pages"("spaceId", "status", "publishedAt");

-- CreateIndex
CREATE INDEX "published_pages_spaceId_botId_contentHash_idx" ON "published_pages"("spaceId", "botId", "contentHash");

-- AddForeignKey
ALTER TABLE "published_pages" ADD CONSTRAINT "published_pages_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "published_pages" ADD CONSTRAINT "published_pages_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "published_pages" ADD CONSTRAINT "published_pages_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "artifacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "published_pages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY published_pages_tenant ON "published_pages"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY published_pages_system ON "published_pages"
  USING (current_setting('app.rls_bypass', true) = 'on');
