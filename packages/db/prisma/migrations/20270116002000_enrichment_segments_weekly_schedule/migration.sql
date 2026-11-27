-- Additive weekly-release tracking on enrichment_segments (safe alongside previous API/worker during deploy).
ALTER TABLE "enrichment_segments"
  ADD COLUMN IF NOT EXISTS "enabledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "enqueuedAt" TIMESTAMP(3);

-- Mark already-enabled segments as enabled now, and mark enqueued if rows already exist in company_enrichments.
UPDATE "enrichment_segments" s
SET
  "enabledAt" = COALESCE(s."enabledAt", now()),
  "enqueuedAt" = COALESCE(
    s."enqueuedAt",
    CASE
      WHEN EXISTS (SELECT 1 FROM "company_enrichments" ce WHERE ce."segment" = s."id") THEN now()
      ELSE NULL
    END
  )
WHERE s."enabled" = true;

-- Seed the weekly rollout queue of high-value B2B segments (disabled until released 1/week by the worker).
INSERT INTO "enrichment_segments" ("id", "cnaes", "nonMeiFirst", "enabled", "position")
VALUES
  ('tecnologia', ARRAY['6201501', '6202300', '6203100', '6204000'], true, false, 3),
  ('saude', ARRAY['8630501', '8630502', '8630503', '8630504'], true, false, 4),
  ('engenharia', ARRAY['7112000', '7111100'], true, false, 5),
  ('marketing_consultoria', ARRAY['7311400', '7319002', '7319003', '7319004', '7020400'], true, false, 6),
  ('imobiliario', ARRAY['6821801', '6821802'], true, false, 7),
  ('construcao', ARRAY['4120400'], true, false, 8),
  ('logistica', ARRAY['4930201', '4930202', '4930203', '4930204'], true, false, 9),
  ('educacao', ARRAY['8513900', '8531700', '8532500'], true, false, 10),
  ('alimentacao', ARRAY['5611201', '5611203'], true, false, 11)
ON CONFLICT ("id") DO NOTHING;
