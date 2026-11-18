-- CreateTable: announcements (global operator-authored product announcements; write-protected by Admin RPC)
CREATE TABLE "announcements" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "ctaLabel" TEXT,
    "ctaUrl" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable: announcement_dismissals (per-user & per-space with RLS)
CREATE TABLE "announcement_dismissals" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_dismissals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "announcements_published_startsAt_endsAt_idx" ON "announcements"("published", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_dismissals_spaceId_userId_announcementId_key" ON "announcement_dismissals"("spaceId", "userId", "announcementId");

-- CreateIndex
CREATE INDEX "announcement_dismissals_spaceId_userId_idx" ON "announcement_dismissals"("spaceId", "userId");

-- AddForeignKey
ALTER TABLE "announcement_dismissals" ADD CONSTRAINT "announcement_dismissals_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_dismissals" ADD CONSTRAINT "announcement_dismissals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_dismissals" ADD CONSTRAINT "announcement_dismissals_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-Level Security on announcement_dismissals
ALTER TABLE "announcement_dismissals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY announcement_dismissals_tenant ON "announcement_dismissals"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY announcement_dismissals_system ON "announcement_dismissals"
  USING (current_setting('app.rls_bypass', true) = 'on');
