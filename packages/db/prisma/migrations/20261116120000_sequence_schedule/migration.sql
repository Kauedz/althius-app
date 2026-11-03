-- Adds, with defaults, when a sequence may send: days, window, daily cap, pause and time zone.
ALTER TABLE "target_sequences"
  ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  ADD COLUMN "sendDays" INTEGER[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5],
  ADD COLUMN "windowStart" TEXT NOT NULL DEFAULT '09:00',
  ADD COLUMN "windowEnd" TEXT NOT NULL DEFAULT '17:00',
  ADD COLUMN "dailyLimit" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "intervalMinutes" INTEGER NOT NULL DEFAULT 30;
