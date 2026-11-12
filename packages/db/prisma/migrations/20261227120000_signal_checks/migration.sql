-- Paid checks of a company's own records (lawsuits, debts, tax compensation, meal-voucher registry): each is made once a
-- month per company and source, so a check that found nothing is not paid for again the next time it is asked.
CREATE TABLE "signal_checks" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "found" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signal_checks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "signal_checks_spaceId_cnpj_sourceId_createdAt_idx" ON "signal_checks"("spaceId", "cnpj", "sourceId", "createdAt");

ALTER TABLE "signal_checks" ADD CONSTRAINT "signal_checks_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all.
ALTER TABLE "signal_checks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signal_checks_system" ON "signal_checks" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "signal_checks_tenant" ON "signal_checks" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
