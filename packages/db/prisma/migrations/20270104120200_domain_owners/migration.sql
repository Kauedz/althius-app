-- Domain-to-CNPJ ownership cache (RDAP when enabled, corporate email domain, or verified footer).
CREATE TABLE "domain_owners" (
    "domain" TEXT NOT NULL,
    "cnpj" TEXT,
    "legalName" TEXT,
    "source" TEXT NOT NULL,
    "rawStatus" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "domain_owners_pkey" PRIMARY KEY ("domain")
);

CREATE INDEX "domain_owners_cnpj_idx" ON "domain_owners"("cnpj");
CREATE INDEX "domain_owners_expiresAt_idx" ON "domain_owners"("expiresAt");
