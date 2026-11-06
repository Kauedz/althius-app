-- Discovery: companies proposed to a workspace, the ones it excluded, and the acceptance of the data-responsibility term.
CREATE TABLE "discovery_candidates" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "legalIdentifier" TEXT,
    "cnpjRoot" TEXT,
    "segment" TEXT,
    "location" JSONB,
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'bot',
    "status" TEXT NOT NULL DEFAULT 'new',
    "accountId" TEXT,
    "createdByBotId" TEXT,
    "createdByUserId" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_candidates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discovery_candidates_spaceId_domain_key" ON "discovery_candidates"("spaceId", "domain");
CREATE UNIQUE INDEX "discovery_candidates_spaceId_cnpjRoot_key" ON "discovery_candidates"("spaceId", "cnpjRoot");
CREATE INDEX "discovery_candidates_spaceId_status_createdAt_idx" ON "discovery_candidates"("spaceId", "status", "createdAt");

CREATE TABLE "discovery_exclusions" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "cnpjRoot" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discovery_exclusions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discovery_exclusions_spaceId_domain_key" ON "discovery_exclusions"("spaceId", "domain");
CREATE UNIQUE INDEX "discovery_exclusions_spaceId_cnpjRoot_key" ON "discovery_exclusions"("spaceId", "cnpjRoot");
CREATE INDEX "discovery_exclusions_spaceId_createdAt_idx" ON "discovery_exclusions"("spaceId", "createdAt");

CREATE TABLE "lgpd_acceptances" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "termVersion" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptCount" INTEGER NOT NULL DEFAULT 1,
    "remember" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "lgpd_acceptances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lgpd_acceptances_spaceId_userId_kind_termVersion_key" ON "lgpd_acceptances"("spaceId", "userId", "kind", "termVersion");

ALTER TABLE "discovery_candidates" ADD CONSTRAINT "discovery_candidates_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "discovery_exclusions" ADD CONSTRAINT "discovery_exclusions_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lgpd_acceptances" ADD CONSTRAINT "lgpd_acceptances_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each workspace sees only its own rows; the system role sees all.
ALTER TABLE "discovery_candidates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "discovery_candidates_system" ON "discovery_candidates" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "discovery_candidates_tenant" ON "discovery_candidates" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

ALTER TABLE "discovery_exclusions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "discovery_exclusions_system" ON "discovery_exclusions" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "discovery_exclusions_tenant" ON "discovery_exclusions" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));

ALTER TABLE "lgpd_acceptances" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lgpd_acceptances_system" ON "lgpd_acceptances" USING (current_setting('app.rls_bypass', true) = 'on');
CREATE POLICY "lgpd_acceptances_tenant" ON "lgpd_acceptances" USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
