-- Preloaded company base: public datasets (nature, partners, PGFN debts),
-- estimates lookups, city coordinates for radius search, and progressive
-- website/social enrichment. Does not import inactive establishments.

-- Instant: every current row is an active establishment (situacao 02).
ALTER TABLE "cnpj_establishments"
  ADD COLUMN "situation" TEXT NOT NULL DEFAULT '02';

CREATE TABLE "cnpj_legal_natures" (
  "root" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cnpj_legal_natures_pkey" PRIMARY KEY ("root")
);
CREATE INDEX "cnpj_legal_natures_code_idx" ON "cnpj_legal_natures" ("code");

CREATE TABLE "cnpj_nature_codes" (
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  CONSTRAINT "cnpj_nature_codes_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "cnpj_partners" (
  "id" BIGSERIAL NOT NULL,
  "root" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "qualification" TEXT,
  "country" TEXT,
  "foreign" BOOLEAN NOT NULL DEFAULT false,
  "enteredAt" TEXT,
  CONSTRAINT "cnpj_partners_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cnpj_partners_root_idx" ON "cnpj_partners" ("root");
CREATE INDEX "cnpj_partners_nameKey_idx" ON "cnpj_partners" ("nameKey");
CREATE INDEX "cnpj_partners_foreign_idx" ON "cnpj_partners" ("foreign") WHERE "foreign" = true;

CREATE TABLE "cnpj_partner_qualifications" (
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  CONSTRAINT "cnpj_partner_qualifications_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "pgfn_debts" (
  "cnpj" TEXT NOT NULL,
  "root" TEXT NOT NULL,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "fgts" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "previdenciaria" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "naoPrevidenciaria" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "period" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pgfn_debts_pkey" PRIMARY KEY ("cnpj")
);
CREATE INDEX "pgfn_debts_root_idx" ON "pgfn_debts" ("root");
CREATE INDEX "pgfn_debts_total_idx" ON "pgfn_debts" ("total");

-- Reserved for a lawful company-level trade list if one is published again.
-- The official MDIC/Secex importer/exporter list was discontinued in 2023.
CREATE TABLE "trade_companies" (
  "cnpj" TEXT NOT NULL,
  "root" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "importer" BOOLEAN NOT NULL DEFAULT false,
  "exporter" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "trade_companies_pkey" PRIMARY KEY ("cnpj", "year")
);
CREATE INDEX "trade_companies_root_idx" ON "trade_companies" ("root");

CREATE TABLE "simples_annex_prefixes" (
  "prefix" TEXT NOT NULL,
  "annex" INTEGER NOT NULL,
  CONSTRAINT "simples_annex_prefixes_pkey" PRIMARY KEY ("prefix")
);

CREATE TABLE "cnpj_city_geo" (
  "code" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "ibgeCode" TEXT,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  CONSTRAINT "cnpj_city_geo_pkey" PRIMARY KEY ("code")
);
CREATE INDEX "cnpj_city_geo_state_idx" ON "cnpj_city_geo" ("state");

CREATE TABLE "public_dataset_imports" (
  "id" TEXT NOT NULL,
  "dataset" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "rows" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "notes" TEXT,
  CONSTRAINT "public_dataset_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "public_dataset_imports_dataset_idx" ON "public_dataset_imports" ("dataset", "startedAt");

CREATE TABLE "enrichment_segments" (
  "id" TEXT NOT NULL,
  "cnaes" TEXT[] NOT NULL,
  "nonMeiFirst" BOOLEAN NOT NULL DEFAULT true,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "position" INTEGER NOT NULL,
  CONSTRAINT "enrichment_segments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_enrichments" (
  "cnpj" TEXT NOT NULL,
  "root" TEXT NOT NULL,
  "segment" TEXT NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 100,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "website" TEXT,
  "websiteSource" TEXT,
  "websiteConfidence" DOUBLE PRECISION,
  "instagram" TEXT,
  "instagramSource" TEXT,
  "instagramConfidence" DOUBLE PRECISION,
  "facebook" TEXT,
  "facebookSource" TEXT,
  "facebookConfidence" DOUBLE PRECISION,
  "linkedin" TEXT,
  "linkedinSource" TEXT,
  "linkedinConfidence" DOUBLE PRECISION,
  "checkedAt" TIMESTAMP(3),
  "nextCheckAt" TIMESTAMP(3),
  "lastError" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "company_enrichments_pkey" PRIMARY KEY ("cnpj")
);
CREATE INDEX "company_enrichments_queue_idx"
  ON "company_enrichments" ("status", "priority", "nextCheckAt");
CREATE INDEX "company_enrichments_segment_idx" ON "company_enrichments" ("segment", "status");
CREATE INDEX "company_enrichments_root_idx" ON "company_enrichments" ("root");

INSERT INTO "enrichment_segments" ("id", "cnaes", "nonMeiFirst", "enabled", "position")
VALUES
  ('contabilidade', ARRAY['6920601', '6920602'], true, true, 1),
  ('juridico', ARRAY['6911701', '6911702', '6911703'], true, true, 2);
