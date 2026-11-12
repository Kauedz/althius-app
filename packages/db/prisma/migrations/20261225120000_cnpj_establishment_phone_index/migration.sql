-- A map place is matched to its company by phone. Additive: older code does not read it.
CREATE INDEX "cnpj_establishments_phone_idx" ON "cnpj_establishments"("phone");
