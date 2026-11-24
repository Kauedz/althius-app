-- Messages already read from a connected mailbox, so a reply goes on the account once. Only the system side (the
-- worker) reads and writes them.
CREATE TABLE "mailbox_messages_seen" (
    "connectionId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mailbox_messages_seen_pkey" PRIMARY KEY ("connectionId","messageId")
);

ALTER TABLE "mailbox_messages_seen" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mailbox_messages_seen_system" ON "mailbox_messages_seen" USING (current_setting('app.rls_bypass', true) = 'on');
