-- Additive: partial indexes on company_enrichments so queue claiming (pending/stale-running) and Descoberta
-- digital-presence filters (hasWebsite/hasInstagram/hasLinkedin/hasFacebook) stay sub-10ms at 13M+ queue rows.
CREATE INDEX IF NOT EXISTS "company_enrichments_running_stale_idx"
    ON "company_enrichments" ("updatedAt", "cnpj")
    WHERE "status" = 'running';

CREATE INDEX IF NOT EXISTS "company_enrichments_pending_order_idx"
    ON "company_enrichments" ("priority", "cnpj")
    WHERE "status" = 'pending';

CREATE INDEX IF NOT EXISTS "company_enrichments_has_website_idx"
    ON "company_enrichments" ("cnpj")
    WHERE "website" IS NOT NULL AND "website" <> '';

CREATE INDEX IF NOT EXISTS "company_enrichments_has_instagram_idx"
    ON "company_enrichments" ("cnpj")
    WHERE "instagram" IS NOT NULL AND "instagram" <> '';

CREATE INDEX IF NOT EXISTS "company_enrichments_has_linkedin_idx"
    ON "company_enrichments" ("cnpj")
    WHERE "linkedin" IS NOT NULL AND "linkedin" <> '';

CREATE INDEX IF NOT EXISTS "company_enrichments_has_facebook_idx"
    ON "company_enrichments" ("cnpj")
    WHERE "facebook" IS NOT NULL AND "facebook" <> '';
