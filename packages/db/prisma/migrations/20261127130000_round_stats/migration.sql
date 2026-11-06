-- What the last search gave back, so a run that found nothing can say why.
ALTER TABLE "discovery_rounds" ADD COLUMN "lastRunStats" JSONB;
