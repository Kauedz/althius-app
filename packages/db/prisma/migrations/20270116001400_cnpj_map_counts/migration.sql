-- Precomputed map counts per municipality and CEP for the map's default filters (head office, private company),
-- so clusters and state totals read about a million small rows instead of the whole registry.
CREATE TABLE "cnpj_map_counts" (
    "cityCode" TEXT NOT NULL,
    "cep" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "n" INTEGER NOT NULL,
    "nHq" INTEGER NOT NULL,
    "nPriv" INTEGER NOT NULL,
    "nHqPriv" INTEGER NOT NULL,
    CONSTRAINT "cnpj_map_counts_pkey" PRIMARY KEY ("cityCode", "cep")
);

-- One pass over the registry; no parallel workers (the database container's shared memory is small).
SET max_parallel_workers_per_gather = 0;
SET work_mem = '256MB';

INSERT INTO "cnpj_map_counts" ("cityCode", "cep", "state", "lat", "lng", "n", "nHq", "nPriv", "nHqPriv")
SELECT e."cityCode", COALESCE(cep."cep", ''), MIN(e."state"),
  COALESCE(MIN(cep."lat"), MIN(geo."lat")), COALESCE(MIN(cep."lng"), MIN(geo."lng")),
  COUNT(*)::int,
  (COUNT(*) FILTER (WHERE e."headOffice"))::int,
  (COUNT(*) FILTER (WHERE ln."code" LIKE '2%'))::int,
  (COUNT(*) FILTER (WHERE e."headOffice" AND ln."code" LIKE '2%'))::int
FROM "cnpj_establishments" e
LEFT JOIN "cnpj_legal_natures" ln ON ln."root" = e."root"
LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"
LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
GROUP BY e."cityCode", COALESCE(cep."cep", '');

RESET work_mem;
RESET max_parallel_workers_per_gather;

CREATE INDEX "cnpj_map_counts_lat_lng_idx" ON "cnpj_map_counts"("lat", "lng");
CREATE INDEX "cnpj_map_counts_state_idx" ON "cnpj_map_counts"("state");
CREATE INDEX "cnpj_map_counts_cep_idx" ON "cnpj_map_counts"("cep");
ANALYZE "cnpj_map_counts";
