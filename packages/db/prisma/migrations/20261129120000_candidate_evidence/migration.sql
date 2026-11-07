-- The signal that brought a candidate, so it can travel with the company when it becomes an account.
ALTER TABLE "discovery_candidates" ADD COLUMN "evidence" JSONB;
