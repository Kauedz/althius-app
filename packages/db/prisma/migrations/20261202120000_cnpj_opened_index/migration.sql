-- Signals of recent openings ask the newest establishments of a state: this keeps that read short.
CREATE INDEX "cnpj_establishments_state_openedAt_idx" ON "cnpj_establishments"("state", "openedAt");
