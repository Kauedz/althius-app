-- Descoberta map/radar: CEP centroids (filled by the public loader) and indexes for bbox joins.

CREATE TABLE "cep_geo" (
    "cep" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "city" TEXT,
    "state" TEXT,
    "source" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cep_geo_pkey" PRIMARY KEY ("cep")
);

CREATE INDEX "cep_geo_lat_lng_idx" ON "cep_geo" ("lat", "lng");
CREATE INDEX "cep_geo_state_idx" ON "cep_geo" ("state");

CREATE INDEX "cnpj_city_geo_lat_lng_idx" ON "cnpj_city_geo" ("lat", "lng");

-- Municipality aggregates and city-geo joins filter by state then city code.
CREATE INDEX "cnpj_establishments_state_cityCode_idx" ON "cnpj_establishments" ("state", "cityCode");

-- A btree on postalCode is reserved for when cep_geo is loaded (see docs/descoberta-api.md).
-- Creating it here would lock 28M rows during migrate; the loader can add it concurrently later.
