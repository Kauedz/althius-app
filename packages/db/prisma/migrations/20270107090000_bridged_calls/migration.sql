-- A WhatsApp call the bridge posted before calls were told apart is kept as a call, not as a message with the
-- bridge's English notice for its text. The notice is the bridge's own fixed wording, so it matches exactly.
UPDATE "target_interactions"
SET "kind" = 'call', "note" = NULL
WHERE "origin" = 'bridge'
  AND "channel" = 'whatsapp'
  AND "kind" IN ('message_received', 'message_sent')
  AND "note" = 'Incoming call. Use the WhatsApp app to answer.';
