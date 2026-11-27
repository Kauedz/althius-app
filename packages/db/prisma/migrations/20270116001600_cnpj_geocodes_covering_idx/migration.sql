-- Index-only box lookups: the CNPJs of a map box come from the index alone (applied by hand on prod 08:20 BRT).
CREATE INDEX CONCURRENTLY IF NOT EXISTS "cnpj_geocodes_lat_lng_cnpj_idx" ON "cnpj_geocodes"("lat", "lng") INCLUDE ("cnpj");
