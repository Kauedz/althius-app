-- Monthly Althius credit cap per workspace member (Dono sets it; null = role default).
ALTER TABLE "space_members" ADD COLUMN IF NOT EXISTS "creditLimit" INTEGER;
