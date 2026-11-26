-- Candidates stay on the search that found them: uniqueness is per space and round.
DROP INDEX IF EXISTS "discovery_candidates_spaceId_domain_key";
DROP INDEX IF EXISTS "discovery_candidates_spaceId_cnpjRoot_key";

-- Per-search uniqueness when the row belongs to a search.
CREATE UNIQUE INDEX "discovery_candidates_spaceId_roundId_domain_key" ON "discovery_candidates" ("spaceId", "roundId", "domain") WHERE "roundId" IS NOT NULL;
CREATE UNIQUE INDEX "discovery_candidates_spaceId_roundId_cnpjRoot_key" ON "discovery_candidates" ("spaceId", "roundId", "cnpjRoot") WHERE "roundId" IS NOT NULL;

-- Workspace-level uniqueness for rows that are not attached to a search.
CREATE UNIQUE INDEX "discovery_candidates_spaceId_domain_null_round_key" ON "discovery_candidates" ("spaceId", "domain") WHERE "roundId" IS NULL;
CREATE UNIQUE INDEX "discovery_candidates_spaceId_cnpjRoot_null_round_key" ON "discovery_candidates" ("spaceId", "cnpjRoot") WHERE "roundId" IS NULL;

-- Shared Meta Ad Library advertiser index (public ads, no workspace row, no personal data).
CREATE TABLE "meta_ad_library_index_runs" (
    "id" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'BR',
    "status" TEXT NOT NULL,
    "keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "adsSeen" INTEGER NOT NULL DEFAULT 0,
    "pagesSeen" INTEGER NOT NULL DEFAULT 0,
    "costMicros" INTEGER NOT NULL DEFAULT 0,
    "triggeredBy" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "meta_ad_library_index_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "meta_ad_library_index_runs_segment_startedAt_idx" ON "meta_ad_library_index_runs" ("segment", "startedAt");
CREATE INDEX "meta_ad_library_index_runs_status_heartbeatAt_idx" ON "meta_ad_library_index_runs" ("status", "heartbeatAt");

CREATE TABLE "meta_ad_library_advertisers" (
    "id" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'BR',
    "pageKey" TEXT NOT NULL,
    "pageId" TEXT,
    "pageName" TEXT NOT NULL,
    "pageUrl" TEXT,
    "domains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "adLibraryUrl" TEXT,
    "adCount" INTEGER NOT NULL DEFAULT 0,
    "lastKeyword" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_ad_library_advertisers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "meta_ad_library_advertisers_segment_country_pageKey_key" ON "meta_ad_library_advertisers" ("segment", "country", "pageKey");
CREATE INDEX "meta_ad_library_advertisers_segment_country_idx" ON "meta_ad_library_advertisers" ("segment", "country");
