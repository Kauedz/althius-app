-- W1b: tópicos (várias conversas por bot), como os "threads" do OpenBot.
-- Aditiva e sem quebra: a conversa principal de cada bot continua em "botId" (único),
-- e os tópicos novos usam "topicBotId". Nenhuma linha existente muda, então não há
-- preenchimento: toda conversa atual já é a conversa principal do seu bot.
ALTER TABLE "threads"
    ADD COLUMN "topicBotId" TEXT,
    ADD COLUMN "topicTitle" TEXT,
    ADD COLUMN "topicTitleSource" TEXT,
    ADD COLUMN "topicUpdatedAt" TIMESTAMP(3),
    ADD COLUMN "topicArchivedAt" TIMESTAMP(3),
    ADD COLUMN "topicRequestId" TEXT,
    ADD COLUMN "branchSourceThreadId" TEXT,
    ADD COLUMN "branchSourceMessageId" TEXT,
    ADD COLUMN "branchThroughMessageId" TEXT;

ALTER TABLE "threads" ADD CONSTRAINT "threads_topicBotId_fkey"
    FOREIGN KEY ("topicBotId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "threads" ADD CONSTRAINT "threads_branchSourceThreadId_fkey"
    FOREIGN KEY ("branchSourceThreadId") REFERENCES "threads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "threads_topicBotId_topicArchivedAt_idx" ON "threads"("topicBotId", "topicArchivedAt");
-- Idempotência de "Ramificar a partir daqui": o mesmo pedido devolve o mesmo tópico.
CREATE UNIQUE INDEX "threads_topicBotId_topicRequestId_key" ON "threads"("topicBotId", "topicRequestId");

-- Um tópico pertence a exatamente um dono, como as outras conversas. A regra nova só
-- amplia a antiga (aceita "topicBotId" como quarto dono), então toda linha atual passa.
-- NOT VALID + VALIDATE evita travar a tabela enquanto confere as linhas existentes.
ALTER TABLE "threads" ADD CONSTRAINT "threads_owner_topic_chk" CHECK (
    num_nonnulls("botId", "groupId", "externalConversationId", "topicBotId") = 1
) NOT VALID;
ALTER TABLE "threads" VALIDATE CONSTRAINT "threads_owner_topic_chk";
ALTER TABLE "threads" DROP CONSTRAINT "threads_owner_chk";
ALTER TABLE "threads" RENAME CONSTRAINT "threads_owner_topic_chk" TO "threads_owner_chk";

-- Todo tópico tem título, origem do título e data de atividade.
ALTER TABLE "threads" ADD CONSTRAINT "threads_topic_fields_chk" CHECK (
    "topicBotId" IS NULL
    OR ("topicTitle" IS NOT NULL AND "topicTitleSource" IN ('auto', 'user') AND "topicUpdatedAt" IS NOT NULL)
) NOT VALID;
ALTER TABLE "threads" VALIDATE CONSTRAINT "threads_topic_fields_chk";

-- RLS: nada muda. "threads_tenant" filtra por "spaceId", que todo tópico carrega.
