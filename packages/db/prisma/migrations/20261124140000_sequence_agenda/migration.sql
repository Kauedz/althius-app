-- The agenda of a sequence: whether it may send on a holiday, and for each step the time the planner gave it and,
-- when it waits, why.
ALTER TABLE "target_sequences" ADD COLUMN "sendOnHolidays" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "target_sequence_steps"
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "waitReason" TEXT,
  ADD COLUMN "waitDetail" TEXT;
