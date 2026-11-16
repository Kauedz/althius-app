-- Esvazia as tabelas do app antes de restaurar uma cópia dos dados (docs/desenvolvedores/migrar-vps.md, passo 4).
-- Deixa de fora o controle de migrações e a base da Receita (cnpj_*), que se refaz com o importador.
-- Use no banco NOVO, com a API e o worker parados:
--   docker compose --env-file .env -f infra/compose/docker-compose.prod.yml exec -T postgres \
--     sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-althius}" -v ON_ERROR_STOP=1' < infra/compose/truncate-app-tables.sql
-- `replica` desliga os gatilhos: a tabela de auditoria de cobrança recusa TRUNCATE com eles ligados.
SET session_replication_role = replica;
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations'
      AND tablename <> '_deferred_migrations'
      AND tablename NOT LIKE 'cnpj\_%'
  LOOP
    EXECUTE format('TRUNCATE TABLE public.%I RESTART IDENTITY CASCADE', r.tablename);
  END LOOP;
END $$;
