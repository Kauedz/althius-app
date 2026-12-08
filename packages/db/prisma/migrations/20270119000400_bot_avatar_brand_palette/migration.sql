-- Bot identity colors move to the brand manual v2.0 palette (cap. 06): signal pink, signal
-- orange, ember, graphite, bone, mist, grey. Saved colors map by family — blue, violet, cyan
-- and magenta to signal pink; green, yellow and orange to signal orange; red to ember; brown
-- to graphite; grey to mist; white to bone — including each color's light/dark variants, in
-- case one was ever stored. Any ::shape_N suffix survives the rewrite, and uploaded photos
-- (data:image/…) are untouched. Safe with the previous release: unknown hexes already render
-- as custom colors, so a bot keeps its look until this runs.
UPDATE "bots"
SET "color" = CASE lower(split_part("color", '::', 1))
    WHEN '#ffffff' THEN '#F4F4F4'
    WHEN '#cbd5e1' THEN '#F4F4F4'
    WHEN '#8b5cf6' THEN '#F7054F'
    WHEN '#a97efe' THEN '#F7054F'
    WHEN '#7c3aed' THEN '#F7054F'
    WHEN '#3b82f6' THEN '#F7054F'
    WHEN '#2a92fe' THEN '#F7054F'
    WHEN '#1d4ed8' THEN '#F7054F'
    WHEN '#06b6d4' THEN '#F7054F'
    WHEN '#1cc3b0' THEN '#F7054F'
    WHEN '#0284c7' THEN '#F7054F'
    WHEN '#ec4899' THEN '#F7054F'
    WHEN '#ff5eb1' THEN '#F7054F'
    WHEN '#be185d' THEN '#F7054F'
    WHEN '#10b981' THEN '#FD6D1F'
    WHEN '#00c972' THEN '#FD6D1F'
    WHEN '#059669' THEN '#FD6D1F'
    WHEN '#eab308' THEN '#FD6D1F'
    WHEN '#ffaf38' THEN '#FD6D1F'
    WHEN '#d97706' THEN '#FD6D1F'
    WHEN '#f97316' THEN '#FD6D1F'
    WHEN '#ff781c' THEN '#FD6D1F'
    WHEN '#ea580c' THEN '#FD6D1F'
    WHEN '#ef4444' THEN '#FF4F2C'
    WHEN '#ff3e51' THEN '#FF4F2C'
    WHEN '#be123c' THEN '#FF4F2C'
    WHEN '#8d6e63' THEN '#353535'
    WHEN '#a27952' THEN '#353535'
    WHEN '#78350f' THEN '#353535'
    WHEN '#64748b' THEN '#8E8E8E'
    WHEN '#94a3b8' THEN '#8E8E8E'
    WHEN '#475569' THEN '#8E8E8E'
  END
  || CASE WHEN "color" LIKE '%::%' THEN '::' || split_part("color", '::', 2) ELSE '' END
WHERE lower(split_part("color", '::', 1)) IN (
  '#ffffff', '#cbd5e1',
  '#8b5cf6', '#a97efe', '#7c3aed',
  '#3b82f6', '#2a92fe', '#1d4ed8',
  '#06b6d4', '#1cc3b0', '#0284c7',
  '#ec4899', '#ff5eb1', '#be185d',
  '#10b981', '#00c972', '#059669',
  '#eab308', '#ffaf38', '#d97706',
  '#f97316', '#ff781c', '#ea580c',
  '#ef4444', '#ff3e51', '#be123c',
  '#8d6e63', '#a27952', '#78350f',
  '#64748b', '#94a3b8', '#475569'
);
