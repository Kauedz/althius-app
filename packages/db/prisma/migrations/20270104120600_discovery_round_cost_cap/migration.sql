-- Nullable per-round spend cap in BRL cents (safe alongside prior release).
ALTER TABLE "discovery_rounds" ADD COLUMN "costCapBrlCents" INTEGER;
