-- deferred
-- Ends the transition from 20261022120000_row_level_security_tenant_tables. Every release since
-- then sets app.rls_version to 2, so these policies only opened the tables to a connection that
-- claims no version: one of those could read and write every Space's rows. Held back one deploy,
-- so no release that predates the version setting is still running when they go.
DO $$
DECLARE
  protected text;
BEGIN
  FOREACH protected IN ARRAY ARRAY[
    'bots', 'runs', 'tasks', 'routines', 'connections', 'mcp_servers', 'mcp_oauth_sessions',
    'bot_mcp_servers', 'computers', 'boards', 'tickets', 'ticket_comments',
    'messaging_identities', 'external_conversations', 'usage_records', 'scratchpad_items',
    'action_approval_rules', 'messaging_outbound', 'external_messages', 'steering_messages',
    'security_events'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', protected || '_previous_release', protected);
  END LOOP;
END $$;
