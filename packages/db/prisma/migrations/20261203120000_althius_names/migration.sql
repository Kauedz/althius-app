-- The product is now Althius: the runtime role, the job queue policy and the bot avatar set
-- take the new name. Renaming keeps the role's grants, default privileges, memberships and
-- SCRAM password (an MD5 password is cleared by a rename and must be set again).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app')
     AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'althius_app') THEN
    BEGIN
      ALTER ROLE rakazo_app RENAME TO althius_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE WARNING 'Cannot rename role rakazo_app to althius_app (the migration role lacks CREATEROLE). Rename it yourself and rerun the deploy.';
    END;
  END IF;
END $$;

DO $$
DECLARE
  queue_table regclass;
BEGIN
  FOR queue_table IN
    SELECT p.polrelid::regclass FROM pg_policy p
    WHERE p.polname = 'rakazo_app_queue'
      AND NOT EXISTS (
        SELECT 1 FROM pg_policy q WHERE q.polrelid = p.polrelid AND q.polname = 'althius_app_queue'
      )
  LOOP
    EXECUTE format('ALTER POLICY rakazo_app_queue ON %s RENAME TO althius_app_queue', queue_table);
  END LOOP;
END $$;

UPDATE "bots" SET "avatarSet" = 'althius' WHERE "avatarSet" = 'rakazo';
