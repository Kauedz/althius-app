-- Additive: stores public website audience ranking band (Tranco / Cloudflare Radar) and detected homepage
-- technologies per active CNPJ. Safe alongside the previous release.
CREATE TABLE IF NOT EXISTS "company_web_signals" (
    "cnpj" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "trafficBand" TEXT NOT NULL,
    "trafficRank" INTEGER,
    "techs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_web_signals_pkey" PRIMARY KEY ("cnpj")
);

CREATE INDEX IF NOT EXISTS "company_web_signals_trafficBand_idx"
    ON "company_web_signals" ("trafficBand");

CREATE INDEX IF NOT EXISTS "company_web_signals_domain_idx"
    ON "company_web_signals" ("domain");

CREATE INDEX IF NOT EXISTS "company_web_signals_techs_gin_idx"
    ON "company_web_signals" USING GIN ("techs");
