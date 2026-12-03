-- Additive migration (zero-downtime safe): Funnel v2 feature flag and ICP models
-- (icp_profiles, icp_personas, signal_definitions, cadence_policies) with workspace RLS.

ALTER TABLE "funnel_space_configs"
    ADD COLUMN IF NOT EXISTS "funnelV2Enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "icp_profiles" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "firmographics" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "icp_profiles_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "icp_profiles_spaceId_idx"
    ON "icp_profiles"("spaceId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'icp_profiles_spaceId_fkey'
    ) THEN
        ALTER TABLE "icp_profiles"
            ADD CONSTRAINT "icp_profiles_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "icp_profiles" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "icp_profiles_tenant" ON "icp_profiles";
CREATE POLICY "icp_profiles_tenant" ON "icp_profiles"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "icp_profiles_system" ON "icp_profiles";
CREATE POLICY "icp_profiles_system" ON "icp_profiles"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "icp_personas" (
    "id" TEXT NOT NULL,
    "icpId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "titles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "forbiddenWords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "seniority" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "departments" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "maxPerAccount" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "icp_personas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "icp_personas_icpId_idx"
    ON "icp_personas"("icpId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'icp_personas_icpId_fkey'
    ) THEN
        ALTER TABLE "icp_personas"
            ADD CONSTRAINT "icp_personas_icpId_fkey"
            FOREIGN KEY ("icpId") REFERENCES "icp_profiles"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "icp_personas" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "icp_personas_tenant" ON "icp_personas";
CREATE POLICY "icp_personas_tenant" ON "icp_personas"
    USING (EXISTS (
        SELECT 1 FROM "icp_profiles" p
        WHERE p."id" = "icp_personas"."icpId"
          AND p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM "icp_profiles" p
        WHERE p."id" = "icp_personas"."icpId"
          AND p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    ));

DROP POLICY IF EXISTS "icp_personas_system" ON "icp_personas";
CREATE POLICY "icp_personas_system" ON "icp_personas"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "signal_definitions" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "icpId" TEXT,
    "kind" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '{}',
    "weight" INTEGER NOT NULL DEFAULT 50,
    "windowDays" INTEGER NOT NULL DEFAULT 30,
    "topN" INTEGER NOT NULL DEFAULT 200,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signal_definitions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "signal_definitions_spaceId_icpId_idx"
    ON "signal_definitions"("spaceId", "icpId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'signal_definitions_spaceId_fkey'
    ) THEN
        ALTER TABLE "signal_definitions"
            ADD CONSTRAINT "signal_definitions_spaceId_fkey"
            FOREIGN KEY ("spaceId") REFERENCES "spaces"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'signal_definitions_icpId_fkey'
    ) THEN
        ALTER TABLE "signal_definitions"
            ADD CONSTRAINT "signal_definitions_icpId_fkey"
            FOREIGN KEY ("icpId") REFERENCES "icp_profiles"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "signal_definitions" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "signal_definitions_tenant" ON "signal_definitions";
CREATE POLICY "signal_definitions_tenant" ON "signal_definitions"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

DROP POLICY IF EXISTS "signal_definitions_system" ON "signal_definitions";
CREATE POLICY "signal_definitions_system" ON "signal_definitions"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE TABLE IF NOT EXISTS "cadence_policies" (
    "id" TEXT NOT NULL,
    "icpId" TEXT NOT NULL,
    "maxSteps" INTEGER NOT NULL DEFAULT 6,
    "minDaysBetween" INTEGER NOT NULL DEFAULT 2,
    "businessDaysOnly" BOOLEAN NOT NULL DEFAULT true,
    "slots" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "stopOnReply" BOOLEAN NOT NULL DEFAULT true,
    "maxCharsByChannel" JSONB NOT NULL DEFAULT '{}',
    "noEmDash" BOOLEAN NOT NULL DEFAULT true,
    "noLinkFirstTouch" BOOLEAN NOT NULL DEFAULT true,
    "maxPeoplePerAccount" INTEGER NOT NULL DEFAULT 3,
    "customRules" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "cadence_policies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cadence_policies_icpId_key"
    ON "cadence_policies"("icpId");

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'cadence_policies_icpId_fkey'
    ) THEN
        ALTER TABLE "cadence_policies"
            ADD CONSTRAINT "cadence_policies_icpId_fkey"
            FOREIGN KEY ("icpId") REFERENCES "icp_profiles"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "cadence_policies" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cadence_policies_tenant" ON "cadence_policies";
CREATE POLICY "cadence_policies_tenant" ON "cadence_policies"
    USING (EXISTS (
        SELECT 1 FROM "icp_profiles" p
        WHERE p."id" = "cadence_policies"."icpId"
          AND p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM "icp_profiles" p
        WHERE p."id" = "cadence_policies"."icpId"
          AND p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    ));

DROP POLICY IF EXISTS "cadence_policies_system" ON "cadence_policies";
CREATE POLICY "cadence_policies_system" ON "cadence_policies"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

CREATE UNIQUE INDEX IF NOT EXISTS "icp_profiles_one_primary_per_space"
    ON "icp_profiles" ("spaceId") WHERE "isPrimary" = true;
CREATE UNIQUE INDEX IF NOT EXISTS "icp_profiles_one_active_per_space"
    ON "icp_profiles" ("spaceId") WHERE "status" = 'active';
