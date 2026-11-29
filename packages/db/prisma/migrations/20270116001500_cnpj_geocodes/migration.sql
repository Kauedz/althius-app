-- Street-number coordinates per establishment from the offline OSM geocoder (exact address, interpolation between
-- OSM numbers, or metres along the named street). Loaded separately; companies without a row keep their CEP.
CREATE TABLE "cnpj_geocodes" (
    "cnpj" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL,
    CONSTRAINT "cnpj_geocodes_pkey" PRIMARY KEY ("cnpj")
);

CREATE INDEX "cnpj_geocodes_lat_lng_idx" ON "cnpj_geocodes"("lat", "lng");
