-- CreateTable
CREATE TABLE "booking_calendars" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "slug" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "bufferMinutes" INTEGER NOT NULL DEFAULT 10,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "minNoticeMinutes" INTEGER NOT NULL DEFAULT 120,
    "maxAdvanceDays" INTEGER NOT NULL DEFAULT 30,
    "availableDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "windowStart" TEXT NOT NULL DEFAULT '09:00',
    "windowEnd" TEXT NOT NULL DEFAULT '18:00',
    "skipBrazilHolidays" BOOLEAN NOT NULL DEFAULT true,
    "meetingUrl" TEXT,
    "hostUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "roundRobinCursor" INTEGER NOT NULL DEFAULT 0,
    "sendEmailReminders" BOOLEAN NOT NULL DEFAULT true,
    "sendWhatsappReminders" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_bookings" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "hostUserId" TEXT NOT NULL,
    "accountId" TEXT,
    "contactId" TEXT,
    "interactionId" TEXT,
    "guestName" TEXT NOT NULL,
    "guestEmail" TEXT NOT NULL,
    "guestCompany" TEXT NOT NULL,
    "guestPhone" TEXT,
    "notes" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "meetingUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "cancelReason" TEXT,
    "manageToken" TEXT NOT NULL,
    "confirmationSentAt" TIMESTAMP(3),
    "reminder24hSentAt" TIMESTAMP(3),
    "reminder1hSentAt" TIMESTAMP(3),
    "noShowDetectedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_calendars_slug_key" ON "booking_calendars"("slug");

-- CreateIndex
CREATE INDEX "booking_calendars_spaceId_active_createdAt_idx" ON "booking_calendars"("spaceId", "active", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_bookings_manageToken_key" ON "meeting_bookings"("manageToken");

-- CreateIndex (prevents concurrent double-booking for the same host on the same active start slot)
CREATE UNIQUE INDEX "meeting_bookings_host_active_slot_key" ON "meeting_bookings"("hostUserId", "startsAt") WHERE "status" = 'scheduled';

-- CreateIndex
CREATE INDEX "meeting_bookings_spaceId_startsAt_idx" ON "meeting_bookings"("spaceId", "startsAt");

-- CreateIndex
CREATE INDEX "meeting_bookings_spaceId_accountId_startsAt_idx" ON "meeting_bookings"("spaceId", "accountId", "startsAt");

-- CreateIndex
CREATE INDEX "meeting_bookings_calendarId_status_startsAt_idx" ON "meeting_bookings"("calendarId", "status", "startsAt");

-- CreateIndex
CREATE INDEX "meeting_bookings_hostUserId_status_startsAt_endsAt_idx" ON "meeting_bookings"("hostUserId", "status", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "meeting_bookings_status_startsAt_idx" ON "meeting_bookings"("status", "startsAt");

-- CreateIndex
CREATE INDEX "meeting_bookings_status_endsAt_idx" ON "meeting_bookings"("status", "endsAt");

-- AddForeignKey
ALTER TABLE "booking_calendars" ADD CONSTRAINT "booking_calendars_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_calendars" ADD CONSTRAINT "booking_calendars_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_bookings" ADD CONSTRAINT "meeting_bookings_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_bookings" ADD CONSTRAINT "meeting_bookings_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "booking_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_bookings" ADD CONSTRAINT "meeting_bookings_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_bookings" ADD CONSTRAINT "meeting_bookings_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "target_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_bookings" ADD CONSTRAINT "meeting_bookings_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "target_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-Level Security
ALTER TABLE "booking_calendars" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_calendars_tenant ON "booking_calendars"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY booking_calendars_system ON "booking_calendars"
  USING (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "meeting_bookings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY meeting_bookings_tenant ON "meeting_bookings"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY meeting_bookings_system ON "meeting_bookings"
  USING (current_setting('app.rls_bypass', true) = 'on');
