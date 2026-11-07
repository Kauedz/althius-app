-- The Federal Revenue's open CNPJ data, imported on demand: public data, the same for every workspace.
CREATE TABLE "cnpj_companies" (
    "root" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "size" TEXT,
    "capital" DOUBLE PRECISION,
    "simples" BOOLEAN,
    "mei" BOOLEAN,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cnpj_companies_pkey" PRIMARY KEY ("root")
);

CREATE TABLE "cnpj_establishments" (
    "cnpj" TEXT NOT NULL,
    "root" TEXT NOT NULL,
    "headOffice" BOOLEAN NOT NULL,
    "tradeName" TEXT,
    "openedAt" TEXT,
    "mainCnae" TEXT NOT NULL,
    "secondaryCnaes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "state" TEXT NOT NULL,
    "cityCode" TEXT NOT NULL,
    "street" TEXT,
    "number" TEXT,
    "complement" TEXT,
    "district" TEXT,
    "districtKey" TEXT,
    "postalCode" TEXT,
    "phone" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cnpj_establishments_pkey" PRIMARY KEY ("cnpj")
);

CREATE INDEX "cnpj_establishments_state_mainCnae_idx" ON "cnpj_establishments"("state", "mainCnae");
CREATE INDEX "cnpj_establishments_mainCnae_idx" ON "cnpj_establishments"("mainCnae");
CREATE INDEX "cnpj_establishments_secondaryCnaes_idx" ON "cnpj_establishments" USING GIN ("secondaryCnaes");
CREATE INDEX "cnpj_establishments_root_idx" ON "cnpj_establishments"("root");

CREATE TABLE "cnpj_cities" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,

    CONSTRAINT "cnpj_cities_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "cnpj_cities_nameKey_idx" ON "cnpj_cities"("nameKey");

CREATE TABLE "cnpj_base_imports" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "states" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "rows" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cnpj_base_imports_pkey" PRIMARY KEY ("id")
);
