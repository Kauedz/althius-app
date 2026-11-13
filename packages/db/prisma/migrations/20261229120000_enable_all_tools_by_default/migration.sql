-- A new bot now starts with every tool on. A bot whose switched-off list is exactly what the old catalog set at creation
-- never had its tools chosen by a person, so it gets them all; a bot with any other list keeps what its owner chose.
UPDATE "bots"
SET "disabledBuiltinTools" = ARRAY[]::text[]
WHERE "disabledBuiltinTools" = ARRAY[
  'computer_observe', 'computer_act', 'browser_navigate', 'browser_snapshot', 'browser_act', 'request_secret',
  'list_secrets', 'forget_secret', 'generate_image', 'save_shared_memory', 'probe_candidates', 'probe_propose',
  'probe_pending', 'probe_score', 'call_user', 'skill_create', 'skill_update', 'skill_delete', 'spawn_bot',
  'archive_bot', 'message_bot', 'handoff_to_bot'
]::text[];
