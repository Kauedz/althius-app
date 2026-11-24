-- Whose own WhatsApp, LinkedIn or mailbox a conversation went through, so only they and the account's assignee read it.
ALTER TABLE "target_interactions" ADD COLUMN "viaUserId" TEXT;

-- What came in through a bridge before this was kept belongs to the person whose chat it was: the one who opened the
-- account's bridged chats, when that is a single person.
UPDATE "target_interactions" AS i
SET "viaUserId" = owners."userId"
FROM (
  SELECT "accountId", MIN("userId") AS "userId"
  FROM "matrix_chats"
  WHERE "probeId" IS NULL
  GROUP BY "accountId"
  HAVING COUNT(DISTINCT "userId") = 1
) AS owners
WHERE i."origin" = 'bridge' AND i."viaUserId" IS NULL AND i."accountId" = owners."accountId";
