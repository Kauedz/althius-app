-- deferred
-- Sequences are sent through the Matrix bridge only: the id of the account at the hosted provider used before is no
-- longer read or written. Held back one deploy so the release before this one, which still selects it, keeps working.
ALTER TABLE "sender_accounts" DROP COLUMN IF EXISTS "unipileAccountId";
