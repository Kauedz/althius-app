-- W2e: cross-process lock for the per-space workflow engine snapshot (API and worker). Additive only.
ALTER TABLE "openbot_workflow_engine_states" ADD COLUMN IF NOT EXISTS "lockOwner" TEXT;
ALTER TABLE "openbot_workflow_engine_states" ADD COLUMN IF NOT EXISTS "lockUntil" TIMESTAMP(3);