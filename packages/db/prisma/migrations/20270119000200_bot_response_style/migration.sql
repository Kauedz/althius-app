-- W1a-6: per-bot reply style (OpenBot host personality "responseStyle"), additive.
-- Every existing bot keeps today's behavior ("natural"). RLS on "bots" is unchanged: the
-- tenant policy filters rows by "spaceId", and a new column does not change which rows match.
ALTER TABLE "bots" ADD COLUMN IF NOT EXISTS "responseStyle" TEXT NOT NULL DEFAULT 'natural';

DO $$
BEGIN
  ALTER TABLE "bots"
    ADD CONSTRAINT "bots_responseStyle_chk" CHECK ("responseStyle" IN ('natural', 'concise')) NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "bots" VALIDATE CONSTRAINT "bots_responseStyle_chk";
