-- The main bot of every workspace is now called Orb. Only the bot onboarding created and still called Chief is
-- renamed; a person's own bot that happens to be named Chief, and a main bot the person already renamed, stay.
UPDATE "bots" SET "name" = 'Orb' WHERE "spawnKey" = 'onboarding:first' AND "name" = 'Chief';
