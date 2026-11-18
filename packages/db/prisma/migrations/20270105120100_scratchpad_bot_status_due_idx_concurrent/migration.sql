-- Sole statement in this migration so it runs outside an implicit
-- transaction: CREATE INDEX CONCURRENTLY errors inside one, and only
-- applies concurrently as a top-level statement.
CREATE INDEX CONCURRENTLY "scratchpad_items_botId_status_dueAt_idx" ON "scratchpad_items"("botId", "status", "dueAt");
