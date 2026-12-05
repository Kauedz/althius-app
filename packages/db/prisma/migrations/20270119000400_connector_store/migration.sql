-- W3a: connector store (OpenBot connector store: WhatsApp multi-number, LinkedIn, e-mail), additive.
-- connector_links: one row per linked account/number of a person in a space. mode = personal (número pessoal) |
--   bot_only (número só do bot). transport = matrix (ponte mautrix) | baileys (reserva quando a ponte falha) |
--   composio (Gmail/Outlook já conectado) | imap (IMAP/SMTP).
-- connector_allowed_senders: "Quem pode escrever" de cada número (contatos e grupos), com somente leitura.
-- connector_pairing_requests: pedidos de acesso de quem escreveu para um número só do bot (código de 6 caracteres).
-- connector_transport_states: estado cifrado da sessão Baileys de um número (nunca em texto puro).
-- RLS: isolamento por spaceId, no estilo de agent_memory_facts.

CREATE TABLE IF NOT EXISTS "connector_links" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'personal',
    "transport" TEXT NOT NULL DEFAULT 'matrix',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "loginId" TEXT,
    "address" TEXT,
    "displayName" TEXT,
    "statusReactions" BOOLEAN NOT NULL DEFAULT true,
    "workingMessage" BOOLEAN NOT NULL DEFAULT true,
    "riskAcceptedAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "connector_links_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "connector_links_spaceId_userId_provider_idx"
    ON "connector_links"("spaceId", "userId", "provider");

CREATE TABLE IF NOT EXISTS "connector_allowed_senders" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "connector_allowed_senders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "connector_allowed_senders_linkId_senderId_key"
    ON "connector_allowed_senders"("linkId", "senderId");
CREATE INDEX IF NOT EXISTS "connector_allowed_senders_spaceId_idx"
    ON "connector_allowed_senders"("spaceId");

CREATE TABLE IF NOT EXISTS "connector_pairing_requests" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "connector_pairing_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "connector_pairing_requests_linkId_code_key"
    ON "connector_pairing_requests"("linkId", "code");
CREATE INDEX IF NOT EXISTS "connector_pairing_requests_spaceId_idx"
    ON "connector_pairing_requests"("spaceId");

CREATE TABLE IF NOT EXISTS "connector_transport_states" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "connector_transport_states_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "connector_transport_states_linkId_key_key"
    ON "connector_transport_states"("linkId", "key");
CREATE INDEX IF NOT EXISTS "connector_transport_states_spaceId_idx"
    ON "connector_transport_states"("spaceId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'connector_links_spaceId_fkey') THEN
    ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_spaceId_fkey"
      FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'connector_links_userId_fkey') THEN
    ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'connector_allowed_senders_linkId_fkey') THEN
    ALTER TABLE "connector_allowed_senders" ADD CONSTRAINT "connector_allowed_senders_linkId_fkey"
      FOREIGN KEY ("linkId") REFERENCES "connector_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'connector_pairing_requests_linkId_fkey') THEN
    ALTER TABLE "connector_pairing_requests" ADD CONSTRAINT "connector_pairing_requests_linkId_fkey"
      FOREIGN KEY ("linkId") REFERENCES "connector_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'connector_transport_states_linkId_fkey') THEN
    ALTER TABLE "connector_transport_states" ADD CONSTRAINT "connector_transport_states_linkId_fkey"
      FOREIGN KEY ("linkId") REFERENCES "connector_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_provider_chk"
    CHECK ("provider" IN ('whatsapp', 'linkedin', 'email')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_mode_chk"
    CHECK ("mode" IN ('personal', 'bot_only')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_transport_chk"
    CHECK ("transport" IN ('matrix', 'baileys', 'composio', 'imap')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "connector_links" ADD CONSTRAINT "connector_links_status_chk"
    CHECK ("status" IN ('pending', 'connected', 'attention', 'disconnected')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "connector_allowed_senders" ADD CONSTRAINT "connector_allowed_senders_kind_chk"
    CHECK ("kind" IN ('contact', 'group')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "connector_links" VALIDATE CONSTRAINT "connector_links_provider_chk";
ALTER TABLE "connector_links" VALIDATE CONSTRAINT "connector_links_mode_chk";
ALTER TABLE "connector_links" VALIDATE CONSTRAINT "connector_links_transport_chk";
ALTER TABLE "connector_links" VALIDATE CONSTRAINT "connector_links_status_chk";
ALTER TABLE "connector_allowed_senders" VALIDATE CONSTRAINT "connector_allowed_senders_kind_chk";

ALTER TABLE "connector_links" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "connector_links_tenant" ON "connector_links";
CREATE POLICY "connector_links_tenant" ON "connector_links"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS "connector_links_system" ON "connector_links";
CREATE POLICY "connector_links_system" ON "connector_links"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "connector_allowed_senders" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "connector_allowed_senders_tenant" ON "connector_allowed_senders";
CREATE POLICY "connector_allowed_senders_tenant" ON "connector_allowed_senders"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS "connector_allowed_senders_system" ON "connector_allowed_senders";
CREATE POLICY "connector_allowed_senders_system" ON "connector_allowed_senders"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "connector_pairing_requests" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "connector_pairing_requests_tenant" ON "connector_pairing_requests";
CREATE POLICY "connector_pairing_requests_tenant" ON "connector_pairing_requests"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS "connector_pairing_requests_system" ON "connector_pairing_requests";
CREATE POLICY "connector_pairing_requests_system" ON "connector_pairing_requests"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "connector_transport_states" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "connector_transport_states_tenant" ON "connector_transport_states";
CREATE POLICY "connector_transport_states_tenant" ON "connector_transport_states"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS "connector_transport_states_system" ON "connector_transport_states";
CREATE POLICY "connector_transport_states_system" ON "connector_transport_states"
    USING (current_setting('app.rls_bypass', true) = 'on')
    WITH CHECK (current_setting('app.rls_bypass', true) = 'on');