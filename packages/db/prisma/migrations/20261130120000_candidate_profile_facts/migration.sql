-- What a search and its cascade learned about a candidate: map listing and public registry facts.
ALTER TABLE "discovery_candidates" ADD COLUMN "profile" JSONB;
