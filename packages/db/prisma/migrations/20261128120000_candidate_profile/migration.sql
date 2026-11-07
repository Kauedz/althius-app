-- What a search can say about a company besides its name and place: a sentence, its size and its tax regime.
ALTER TABLE "discovery_candidates" ADD COLUMN "description" TEXT;
ALTER TABLE "discovery_candidates" ADD COLUMN "employees" INTEGER;
ALTER TABLE "discovery_candidates" ADD COLUMN "taxRegime" TEXT;
