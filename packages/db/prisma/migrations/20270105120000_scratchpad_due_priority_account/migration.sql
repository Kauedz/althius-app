-- Additive columns on scratchpad_items so previous API/worker releases keep running safely.
ALTER TABLE "scratchpad_items"
  ADD COLUMN "dueAt" TIMESTAMP(3),
  ADD COLUMN "priority" TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN "accountId" TEXT;
