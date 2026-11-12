-- Bots that never chose which tools they have start with the catalog's default: the tools that are off unless a person
-- turns them on. A bot that already chose (a non-empty list) is left as it is. Older code reads the longer list the same way.
UPDATE "bots"
SET "disabledBuiltinTools" = ARRAY['probe_candidates', 'probe_propose', 'probe_pending', 'probe_score', 'call_user', 'generate_image', 'request_secret', 'list_secrets', 'forget_secret', 'browser_navigate', 'browser_snapshot', 'browser_act', 'computer_observe', 'computer_act', 'save_shared_memory', 'skill_create', 'skill_update', 'skill_delete', 'spawn_bot', 'archive_bot', 'message_bot', 'handoff_to_bot']::TEXT[]
WHERE cardinality("disabledBuiltinTools") = 0;
