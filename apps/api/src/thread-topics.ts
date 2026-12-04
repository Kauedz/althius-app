import { randomUUID } from "node:crypto";
import type { Actor, Topic, TopicErrorReason } from "@althius/contracts";
import {
  branchSourceTitle,
  branchTopicTitle,
  fitTopicTitle,
  TOPIC_ERROR_MESSAGES,
  TOPIC_LIMITS,
  topicTitle,
  topicTitleFromText,
} from "@althius/contracts";
import { ACTIVE_RUN_STATUSES } from "@althius/core";
import type { Prisma, PrismaClient } from "@althius/db";
import { createRepos, isPartialReplyClientNonce } from "@althius/db";

/**
 * Topics: extra conversations of a bot beside its main chat, ported from OpenBot's agent
 * threads (src/backend/agent-tasks/agent-tasks.ts + agent-threads/agent-thread-store.ts).
 * The main chat stays the bot's `thread` (threads.botId); a topic is a thread whose
 * `topicBotId` is the bot. Every query runs under the request's space, so RLS applies.
 */
export class TopicError extends Error {
  constructor(readonly reason: TopicErrorReason) {
    super(TOPIC_ERROR_MESSAGES[reason]);
    this.name = "TopicError";
  }
}

// Copiado do OpenBot: packages/i18n/src/messages/{en,pt}/status/agent.ts ("status.agent.branchTitle")
const BRANCH_TITLE = { "pt-BR": "Chat ramificado", en: "Branched chat" } as const;
export type TopicLocale = keyof typeof BRANCH_TITLE;

const topicSelect = {
  id: true,
  topicBotId: true,
  topicTitle: true,
  topicTitleSource: true,
  topicUpdatedAt: true,
  topicArchivedAt: true,
  createdAt: true,
  unread: true,
  branchSourceThreadId: true,
  branchSourceMessageId: true,
  branchThroughMessageId: true,
  branchSourceThread: { select: { botId: true, topicTitle: true } },
  runs: {
    where: { status: { in: [...ACTIVE_RUN_STATUSES] } },
    select: { id: true },
    take: 1,
  },
  messages: { orderBy: { seq: "desc" }, take: 1, select: { createdAt: true } },
} satisfies Prisma.ThreadSelect;

type TopicRow = Prisma.ThreadGetPayload<{ select: typeof topicSelect }>;

export interface TopicRecord {
  id: string;
  botId: string;
  title: string;
  titleSource: "auto" | "user";
  closedAt: Date | null;
  branched: boolean;
}

function record(row: TopicRow): TopicRecord {
  return {
    id: row.id,
    botId: row.topicBotId!,
    title: row.topicTitle!,
    titleSource: row.topicTitleSource === "user" ? "user" : "auto",
    closedAt: row.topicArchivedAt,
    branched: row.branchSourceMessageId !== null,
  };
}

// Copiado do OpenBot: src/backend/agent-tasks/agent-tasks.ts (#publicTask, #publicBranch)
export function publicTopic(row: TopicRow): Topic {
  const lastMessageAt = row.messages[0]?.createdAt;
  const touched =
    row.topicUpdatedAt && row.topicUpdatedAt > row.createdAt ? row.topicUpdatedAt : row.createdAt;
  const updatedAt = lastMessageAt && lastMessageAt > touched ? lastMessageAt : touched;
  return {
    id: row.id,
    botId: row.topicBotId!,
    title: fitTopicTitle(row.topicTitle ?? ""),
    titleSource: row.topicTitleSource === "user" ? "user" : "auto",
    running: row.runs.length > 0,
    unread: row.unread,
    createdAt: row.createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    closedAt: row.topicArchivedAt?.toISOString() ?? null,
    branch: publicBranch(row),
  };
}

function publicBranch(row: TopicRow): Topic["branch"] {
  const { branchSourceThreadId, branchSourceMessageId, branchThroughMessageId } = row;
  if (!branchSourceThreadId || !branchSourceMessageId || !branchThroughMessageId) return null;
  if (row.branchSourceThread?.botId === row.topicBotId)
    return {
      sourceTopicId: null,
      sourceTitle: null,
      sourceMessageId: branchSourceMessageId,
      throughMessageId: branchThroughMessageId,
    };
  const sourceTitle = row.branchSourceThread?.topicTitle;
  return {
    sourceTopicId: branchSourceThreadId,
    sourceTitle: sourceTitle ? fitTopicTitle(sourceTitle) : null,
    sourceMessageId: branchSourceMessageId,
    throughMessageId: branchThroughMessageId,
  };
}

/** The text a person typed: the first text block of a message. */
export function messageText(blocks: unknown): string {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (
      block &&
      typeof block === "object" &&
      typeof (block as { text?: unknown }).text === "string"
    )
      return (block as { text: string }).text;
  }
  return "";
}

export interface BranchMessageRow {
  id: string;
  seq: number;
  role: string;
  blocks: Prisma.JsonValue;
  botId: string | null;
  authorUserId: string | null;
  replyToMessageId: string | null;
  replyQuote: string | null;
  createdAt: Date;
}

export interface BranchMessageCopy extends Omit<BranchMessageRow, "replyToMessageId"> {
  replyToMessageId?: string;
}

// Copiado do OpenBot: src/backend/agent-threads/agent-thread-store.ts (copyBranchMessages).
// Reações e entrega não são copiadas; respostas apontam para as cópias. Os números (seq)
// recomeçam em 0 no tópico novo.
export function copyBranchMessages(messages: readonly BranchMessageRow[]): BranchMessageCopy[] {
  const ids = new Map(messages.map((message) => [message.id, randomUUID()]));
  return messages.map((message, index) => {
    const { replyToMessageId, ...copy } = message;
    const replyTo = replyToMessageId ? ids.get(replyToMessageId) : undefined;
    return {
      ...structuredClone(copy),
      id: ids.get(message.id) ?? message.id,
      seq: index,
      ...(replyTo ? { replyToMessageId: replyTo } : {}),
    };
  });
}

export function createThreadTopics(prisma: PrismaClient) {
  const repos = createRepos(prisma);

  async function requireBot(actor: Actor, botId: string) {
    const bot = await repos.getBot(actor, botId);
    if (!bot.thread) throw new TopicError("not-found");
    return bot;
  }

  async function openTopicCount(db: Prisma.TransactionClient | PrismaClient, botId: string) {
    return db.thread.count({ where: { topicBotId: botId, topicArchivedAt: null } });
  }

  // Copiado do OpenBot: agent-tasks.ts (#requireRoom)
  async function requireRoom(db: Prisma.TransactionClient | PrismaClient, botId: string) {
    if ((await openTopicCount(db, botId)) >= TOPIC_LIMITS.topics)
      throw new TopicError("open-limit");
  }

  async function findTopic(
    db: Prisma.TransactionClient | PrismaClient,
    actor: Actor,
    botId: string,
    topicId: string,
  ) {
    return db.thread.findFirst({
      where: { id: topicId, topicBotId: botId, spaceId: actor.spaceId },
      select: topicSelect,
    });
  }

  // Copiado do OpenBot: agent-tasks.ts (require)
  async function requireTopic(actor: Actor, botId: string, topicId: string) {
    await requireBot(actor, botId);
    const row = await findTopic(prisma, actor, botId, topicId);
    if (!row) throw new TopicError("not-found");
    return row;
  }

  async function reload(actor: Actor, botId: string, topicId: string): Promise<Topic> {
    const row = await findTopic(prisma, actor, botId, topicId);
    if (!row) throw new TopicError("not-found");
    return publicTopic(row);
  }

  /** Bot lock: OpenBot serialises branches and starts per agent with a semaphore. */
  async function lockBot(tx: Prisma.TransactionClient, botId: string) {
    await tx.$queryRaw`SELECT id FROM bots WHERE id = ${botId} FOR UPDATE`;
  }

  return {
    /** The topic a thread target points at, for `resolveThreadTarget`. */
    async target(
      actor: Actor,
      botId: string,
      topicId: string,
    ): Promise<{ threadId: string; closed: boolean }> {
      const row = await prisma.thread.findFirst({
        where: { id: topicId, topicBotId: botId, spaceId: actor.spaceId },
        select: { id: true, topicArchivedAt: true },
      });
      if (!row) throw new TopicError("not-found");
      return { threadId: row.id, closed: row.topicArchivedAt !== null };
    },

    async get(actor: Actor, input: { botId: string; topicId: string }): Promise<Topic> {
      return publicTopic(await requireTopic(actor, input.botId, input.topicId));
    },

    // Copiado do OpenBot: agent-tasks.ts (snapshot, archivedPage) + agent-thread-store.ts (openTaskIds)
    async list(actor: Actor, input: { botId: string; archived?: boolean }) {
      const bot = await requireBot(actor, input.botId);
      const rows = await prisma.thread.findMany({
        where: {
          topicBotId: bot.id,
          spaceId: actor.spaceId,
          topicArchivedAt: input.archived ? { not: null } : null,
        },
        orderBy: input.archived
          ? [{ topicArchivedAt: "desc" }, { id: "asc" }]
          : [{ createdAt: "asc" }, { id: "asc" }],
        take: TOPIC_LIMITS.topics,
        select: topicSelect,
      });
      return { topics: rows.map(publicTopic), limit: TOPIC_LIMITS.topics };
    },

    // Copiado do OpenBot: agent-tasks.ts (create) — origem "user", título do texto.
    async create(
      actor: Actor,
      input: { botId: string; text: string; requestId?: string },
    ): Promise<{ topic: Topic; created: boolean }> {
      const bot = await requireBot(actor, input.botId);
      const title = topicTitleFromText(input.text);
      if (!title) throw new TopicError("title-required");
      const { id, created } = await prisma.$transaction(async (tx) => {
        await lockBot(tx, bot.id);
        if (input.requestId) {
          const earlier = await tx.thread.findFirst({
            where: { topicBotId: bot.id, topicRequestId: input.requestId },
            select: { id: true },
          });
          if (earlier) return { id: earlier.id, created: false };
        }
        await requireRoom(tx, bot.id);
        const row = await tx.thread.create({
          data: {
            spaceId: actor.spaceId,
            userId: actor.userId,
            topicBotId: bot.id,
            topicTitle: title,
            topicTitleSource: "auto",
            topicUpdatedAt: new Date(),
            topicRequestId: input.requestId ?? null,
          },
          // spaceId and userId let content encryption seal the messages written next in this transaction.
          select: { id: true, spaceId: true, userId: true },
        });
        return { id: row.id, created: true };
      });
      return { topic: await reload(actor, bot.id, id), created };
    },

    // Copiado do OpenBot: agent-tasks.ts (rename) + agent-thread-store.ts (rename: title_source = 'user')
    async rename(
      actor: Actor,
      input: { botId: string; topicId: string; title: string },
    ): Promise<Topic> {
      const row = await requireTopic(actor, input.botId, input.topicId);
      const trimmed = topicTitle(input.title);
      if (!trimmed) throw new TopicError("title-required");
      await prisma.thread.update({
        where: { id: row.id },
        data: { topicTitle: trimmed, topicTitleSource: "user", topicUpdatedAt: new Date() },
      });
      return reload(actor, input.botId, row.id);
    },

    // Copiado do OpenBot: agent-tasks.ts (close) + agent-thread-store.ts (close: archived_at)
    async archive(actor: Actor, input: { botId: string; topicId: string }): Promise<Topic> {
      const row = await requireTopic(actor, input.botId, input.topicId);
      if (row.topicArchivedAt === null) {
        await prisma.thread.update({
          where: { id: row.id },
          data: { topicArchivedAt: new Date(), topicUpdatedAt: new Date() },
        });
      }
      return reload(actor, input.botId, row.id);
    },

    // Copiado do OpenBot: agent-tasks.ts (reopen) — reabrir respeita o limite de tópicos abertos.
    async reopen(actor: Actor, input: { botId: string; topicId: string }): Promise<Topic> {
      const row = await requireTopic(actor, input.botId, input.topicId);
      if (row.topicArchivedAt !== null) {
        await prisma.$transaction(async (tx) => {
          await lockBot(tx, input.botId);
          await requireRoom(tx, input.botId);
          await tx.thread.update({
            where: { id: row.id },
            data: { topicArchivedAt: null, topicUpdatedAt: new Date() },
          });
        });
      }
      return reload(actor, input.botId, row.id);
    },

    // Copiado do OpenBot: agent-tasks.ts (discard) — desfaz um tópico cujo primeiro envio falhou.
    async discard(actor: Actor, input: { botId: string; topicId: string }): Promise<void> {
      await prisma.thread.deleteMany({
        where: { id: input.topicId, topicBotId: input.botId, spaceId: actor.spaceId },
      });
    },

    // Copiado do OpenBot: agent-tasks.ts (#branch, #branchSource) + agent-thread-store.ts
    // (branchFor, branchSource, branch, titles). Effect -> async/await numa transação.
    async branch(
      actor: Actor,
      input: {
        botId: string;
        topicId: string | null;
        messageId: string;
        requestId: string;
        locale?: TopicLocale;
      },
    ): Promise<Topic> {
      const bot = await requireBot(actor, input.botId);
      const mainThreadId = bot.thread!.id;
      const id = await prisma.$transaction(
        async (tx) => {
          await lockBot(tx, bot.id);
          // branchFor: the same request returns the topic it already made.
          const earlier = await tx.thread.findFirst({
            where: { topicBotId: bot.id, topicRequestId: input.requestId },
            select: { id: true },
          });
          if (earlier) return earlier.id;

          // #branchSource
          let source: { threadId: string; title: string | null };
          if (input.topicId === null) {
            source = { threadId: mainThreadId, title: null };
          } else {
            const topic = await findTopic(tx, actor, bot.id, input.topicId);
            if (!topic) throw new TopicError("not-found");
            source = { threadId: topic.id, title: branchSourceTitle(record(topic)) };
          }
          const running = await tx.run.findFirst({
            where: { threadId: source.threadId, status: { in: [...ACTIVE_RUN_STATUSES] } },
            select: { id: true },
          });
          if (running) throw new TopicError("source-busy");
          await requireRoom(tx, bot.id);

          // branchSource: a finished bot answer, and everything up to the end of its turn.
          const chosen = await tx.message.findFirst({
            where: { id: input.messageId, threadId: source.threadId, role: "bot" },
            select: { seq: true, runId: true, clientNonce: true },
          });
          if (!chosen || isPartialReplyClientNonce(chosen.clientNonce))
            throw new TopicError("message-not-found");
          const turnEnd = chosen.runId
            ? await tx.message.findFirst({
                where: { threadId: source.threadId, runId: chosen.runId },
                orderBy: { seq: "desc" },
                select: { seq: true },
              })
            : null;
          const throughSeq = Math.max(chosen.seq, turnEnd?.seq ?? chosen.seq);
          const rows = await tx.message.findMany({
            where: { threadId: source.threadId, seq: { lte: throughSeq } },
            orderBy: { seq: "asc" },
            select: {
              id: true,
              seq: true,
              role: true,
              blocks: true,
              botId: true,
              authorUserId: true,
              replyToMessageId: true,
              replyQuote: true,
              createdAt: true,
            },
          });

          const titles = await tx.thread.findMany({
            where: { topicBotId: bot.id },
            select: { topicTitle: true },
          });
          const title =
            source.title === null
              ? topicTitleFromText(
                  messageText(rows.findLast((message) => message.role === "user")?.blocks),
                ) || BRANCH_TITLE[input.locale ?? "pt-BR"]
              : branchTopicTitle(
                  source.title,
                  titles.flatMap((row) => (row.topicTitle ? [row.topicTitle] : [])),
                );

          const copies = copyBranchMessages(rows);
          const through = copies.at(-1);
          const created = await tx.thread.create({
            data: {
              spaceId: actor.spaceId,
              userId: actor.userId,
              topicBotId: bot.id,
              topicTitle: title,
              topicTitleSource: "auto",
              topicUpdatedAt: new Date(),
              topicRequestId: input.requestId,
              branchSourceThreadId: source.threadId,
              branchSourceMessageId: input.messageId,
              branchThroughMessageId: through?.id ?? null,
              nextMessageSeq: copies.length,
              // OpenBot marks the branch read through the copied answer.
              lastReadSeq: copies.length - 1,
            },
            // spaceId and userId let content encryption seal the messages written next in this transaction.
            select: { id: true, spaceId: true, userId: true },
          });
          for (const copy of copies) {
            await tx.message.create({
              data: {
                id: copy.id,
                threadId: created.id,
                seq: copy.seq,
                role: copy.role,
                blocks: copy.blocks as Prisma.InputJsonValue,
                botId: copy.botId,
                authorUserId: copy.authorUserId,
                replyToMessageId: copy.replyToMessageId,
                replyQuote: copy.replyQuote,
                createdAt: copy.createdAt,
              },
            });
          }
          return created.id;
        },
        { timeout: 30_000 },
      );
      return reload(actor, bot.id, id);
    },
  };
}
