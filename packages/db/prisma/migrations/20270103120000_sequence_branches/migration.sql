-- A cadence is a tree: a step can wait on a question (was the invitation accepted?) and belong to one answer of it.
-- Adding columns with a default is safe while the previous release still runs.
ALTER TABLE "target_sequence_steps" ADD COLUMN "condition" TEXT, ADD COLUMN "branch" TEXT;
ALTER TABLE "target_sequences" ADD COLUMN "outcomes" JSONB NOT NULL DEFAULT '{}';
