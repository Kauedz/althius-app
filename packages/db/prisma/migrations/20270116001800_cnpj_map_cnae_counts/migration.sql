-- Precomputed map counts per CNAE and municipality (primary and primary+secondary deduplicated per establishment).
-- Schema only: initial population runs outside deploy migrations via the refresh-map-counts CLI so deploy locks
-- stay short and disk growth is monitored one state at a time.
CREATE TABLE "cnpj_map_cnae_counts" (
    "cnae" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "cityCode" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "nMain" INTEGER NOT NULL,
    "nMainHq" INTEGER NOT NULL,
    "nMainPriv" INTEGER NOT NULL,
    "nMainHqPriv" INTEGER NOT NULL,
    "nAny" INTEGER NOT NULL,
    "nAnyHq" INTEGER NOT NULL,
    "nAnyPriv" INTEGER NOT NULL,
    "nAnyHqPriv" INTEGER NOT NULL,
    CONSTRAINT "cnpj_map_cnae_counts_pkey" PRIMARY KEY ("cnae", "state", "cityCode")
);

CREATE INDEX "cnpj_map_cnae_counts_cnae_lat_lng_idx" ON "cnpj_map_cnae_counts"("cnae", "lat", "lng");
CREATE INDEX "cnpj_map_cnae_counts_state_idx" ON "cnpj_map_cnae_counts"("state");
