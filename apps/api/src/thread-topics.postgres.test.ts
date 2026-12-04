import type { Actor } from "@althius/contracts";
import {
  createDb,
  createRepos,
  createThreadMessage,
  IsolationError,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";
import { resolveThreadTarget } from "./thread-target.js";
import { createThreadTopics, TopicError } from "./thread-topics.js";

// The runtime login, so row-level security applies exactly as it does in a deployment.
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled).sequential("bot topics (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let actor: Actor;
  let stranger: Actor;
  const input = { title: "", description: "", instructions: "", notifyOnFinish: true };

  const identity = async (label: string): Promise<Actor> => {
    const row = await runAsSystem("topics fixture", () =>
      provisionMessagingIdentity(
        db.prisma,
        { provider: "sendblue", address: `topics-${label}-${crypto.randomUUID()}` },
        { signupsEnabled: undefined, signupAllowlist: undefined },
      ),
    );
    return { ...row, email: `${label}@example.test`, isDeploymentOwner: false };
  };
  const client = (who: Actor) =>
    createRouterClient(createRouter({ prisma: db.prisma, env: {} } as unknown as RouterDeps), {
      context: { actor: who },
    });
  const asActor = <T>(who: Actor, run: () => Promise<T>) => runAsTenant(who, run);

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    actor = await identity("owner");
    stranger = await identity("stranger");
  });

  afterAll(async () => {
    await db?.prisma.$disconnect();
    await db?.pool.end();
  });

  it("keeps the main chat and adds topics beside it", async () => {
    await asActor(actor, async () => {
      const repos = createRepos(db.prisma);
      const topics = createThreadTopics(db.prisma);
      const bot = await repos.createBot(actor, { ...input, name: "Orbe" });
      const main = await resolveThreadTarget(db.prisma, actor, { botId: bot.id });
      expect((await client(actor).topics.list({ botId: bot.id })).topics).toEqual([]);

      const { topic, created } = await topics.create(actor, {
        botId: bot.id,
        text: "\n  Prospectar SaaS em SP \nDetalhes",
        requestId: "start-1",
      });
      expect(created).toBe(true);
      expect(topic).toMatchObject({
        title: "Prospectar SaaS em SP",
        titleSource: "auto",
        closedAt: null,
        branch: null,
      });
      const again = await topics.create(actor, {
        botId: bot.id,
        text: "outro",
        requestId: "start-1",
      });
      expect(again).toMatchObject({ created: false, topic: { id: topic.id } });

      // The bot keeps its one main chat; the topic is a different thread.
      const target = await resolveThreadTarget(db.prisma, actor, {
        botId: bot.id,
        topicId: topic.id,
      });
      expect(target.threadId).toBe(topic.id);
      expect(target.threadId).not.toBe(main.threadId);
      expect((await repos.getBot(actor, bot.id)).thread?.id).toBe(main.threadId);

      const renamed = await client(actor).topics.rename({
        botId: bot.id,
        topicId: topic.id,
        title: " Pipeline Q3 ",
      });
      expect(renamed).toMatchObject({ title: "Pipeline Q3", titleSource: "user" });

      const archived = await client(actor).topics.archive({ botId: bot.id, topicId: topic.id });
      expect(archived.closedAt).not.toBeNull();
      expect((await client(actor).topics.list({ botId: bot.id })).topics).toEqual([]);
      expect(
        (await client(actor).topics.list({ botId: bot.id, archived: true })).topics.map(
          (row) => row.id,
        ),
      ).toEqual([topic.id]);
      const archivedTarget = await resolveThreadTarget(db.prisma, actor, {
        botId: bot.id,
        topicId: topic.id,
      });
      expect(archivedTarget.kind === "bot" && archivedTarget.topicArchived).toBe(true);
      const reopened = await client(actor).topics.reopen({ botId: bot.id, topicId: topic.id });
      expect(reopened.closedAt).toBeNull();

      // A topic of one bot is not a topic of another.
      const other = await repos.createBot(actor, { ...input, name: "Outro" });
      await expect(
        resolveThreadTarget(db.prisma, actor, { botId: other.id, topicId: topic.id }),
      ).rejects.toBeInstanceOf(IsolationError);
      await expect(
        client(actor).topics.rename({ botId: other.id, topicId: topic.id, title: "x" }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("hides topics from another space (RLS) and from another person", async () => {
    const { bot, topicId } = await asActor(actor, async () => {
      const bot = await createRepos(db.prisma).createBot(actor, { ...input, name: "Privado" });
      const { topic } = await createThreadTopics(db.prisma).create(actor, {
        botId: bot.id,
        text: "Segredo",
      });
      return { bot, topicId: topic.id };
    });
    await asActor(stranger, async () => {
      expect(await db.prisma.thread.findUnique({ where: { id: topicId } })).toBeNull();
      await expect(
        resolveThreadTarget(db.prisma, stranger, { botId: bot.id, topicId }),
      ).rejects.toBeInstanceOf(IsolationError);
      await expect(client(stranger).topics.list({ botId: bot.id })).rejects.toBeTruthy();
    });
  });

  it("branches from a finished answer, once per request, numbering branches of branches", async () => {
    await asActor(actor, async () => {
      const repos = createRepos(db.prisma);
      const bot = await repos.createBot(actor, { ...input, name: "Ramos" });
      const main = await resolveThreadTarget(db.prisma, actor, { botId: bot.id });
      const before = await db.prisma.message.count({ where: { threadId: main.threadId } });
      const ask = await createThreadMessage(db.prisma, {
        threadId: main.threadId,
        role: "user",
        blocks: [{ kind: "text", text: "Liste leads de fintechs em SP" }],
      });
      const answer = await createThreadMessage(db.prisma, {
        threadId: main.threadId,
        role: "bot",
        botId: bot.id,
        replyToMessageId: ask.id,
        blocks: [{ kind: "text", text: "Aqui estão 3 leads." }],
      });
      await createThreadMessage(db.prisma, {
        threadId: main.threadId,
        role: "user",
        blocks: [{ kind: "text", text: "Depois do ramo" }],
      });

      await expect(
        client(actor).topics.branch({
          botId: bot.id,
          topicId: null,
          messageId: ask.id,
          requestId: "bad",
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST", data: { reason: "message-not-found" } });

      const branch = await client(actor).topics.branch({
        botId: bot.id,
        topicId: null,
        messageId: answer.id,
        requestId: "r1",
      });
      expect(branch).toMatchObject({ title: "Liste leads de fintechs em SP", titleSource: "auto" });
      expect(branch.branch).toMatchObject({
        sourceTopicId: null,
        sourceTitle: null,
        sourceMessageId: answer.id,
      });
      const copied = await db.prisma.message.findMany({
        where: { threadId: branch.id },
        orderBy: { seq: "asc" },
      });
      expect(copied.length).toBe(before + 2);
      expect(copied.at(-1)?.id).toBe(branch.branch?.throughMessageId);
      expect(copied.at(-1)?.replyToMessageId).toBe(copied.at(-2)?.id);
      const branchThread = await db.prisma.thread.findUniqueOrThrow({ where: { id: branch.id } });
      expect(branchThread).toMatchObject({
        nextMessageSeq: copied.length,
        lastReadSeq: copied.length - 1,
        unread: false,
      });
      // The main chat is untouched.
      expect(await db.prisma.message.count({ where: { threadId: main.threadId } })).toBe(
        before + 3,
      );

      const same = await client(actor).topics.branch({
        botId: bot.id,
        topicId: null,
        messageId: answer.id,
        requestId: "r1",
      });
      expect(same.id).toBe(branch.id);

      const lastCopy = copied.at(-1)!;
      const second = await client(actor).topics.branch({
        botId: bot.id,
        topicId: branch.id,
        messageId: lastCopy.id,
        requestId: "r2",
      });
      expect(second.title).toBe("Liste leads de fintechs em SP #2");
      expect(second.branch).toMatchObject({
        sourceTopicId: branch.id,
        sourceTitle: "Liste leads de fintechs em SP",
      });
      const third = await client(actor).topics.branch({
        botId: bot.id,
        topicId: second.id,
        messageId: (
          await db.prisma.message.findFirstOrThrow({
            where: { threadId: second.id, role: "bot" },
            orderBy: { seq: "desc" },
          })
        ).id,
        requestId: "r3",
      });
      expect(third.title).toBe("Liste leads de fintechs em SP #3");

      // A running turn in the source blocks the branch, as in OpenBot.
      const scope = {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId: bot.id,
        threadId: main.threadId,
      };
      const task = await db.prisma.task.create({
        data: { ...scope, prompt: "x", status: "running" },
      });
      await db.prisma.run.create({
        data: { ...scope, taskId: task.id, status: "running", trigger: "user" },
      });
      await expect(
        client(actor).topics.branch({
          botId: bot.id,
          topicId: null,
          messageId: answer.id,
          requestId: "r4",
        }),
      ).rejects.toMatchObject({ data: { reason: "source-busy" } });
    });
  });

  it("caps open topics and refuses a thread with two owners", async () => {
    await asActor(actor, async () => {
      const bot = await createRepos(db.prisma).createBot(actor, { ...input, name: "Limite" });
      const topics = createThreadTopics(db.prisma);
      for (let index = 0; index < 50; index++)
        await topics.create(actor, { botId: bot.id, text: `Tópico ${index}` });
      await expect(topics.create(actor, { botId: bot.id, text: "Um a mais" })).rejects.toEqual(
        new TopicError("open-limit"),
      );
      const first = (await topics.list(actor, { botId: bot.id })).topics[0]!;
      await topics.archive(actor, { botId: bot.id, topicId: first.id });
      await expect(
        topics.create(actor, { botId: bot.id, text: "Cabe agora" }),
      ).resolves.toMatchObject({ created: true });
      await expect(topics.reopen(actor, { botId: bot.id, topicId: first.id })).rejects.toEqual(
        new TopicError("open-limit"),
      );

      await expect(
        db.prisma.thread.create({
          data: {
            spaceId: actor.spaceId,
            userId: actor.userId,
            botId: bot.id,
            topicBotId: bot.id,
            topicTitle: "x",
            topicTitleSource: "auto",
            topicUpdatedAt: new Date(),
          },
        }),
      ).rejects.toBeTruthy();
      await expect(
        db.prisma.thread.create({
          data: { spaceId: actor.spaceId, userId: actor.userId, topicBotId: bot.id },
        }),
      ).rejects.toBeTruthy();

      // Removing the bot removes its topics.
      await db.prisma.bot.delete({ where: { id: bot.id } });
      expect(await db.prisma.thread.count({ where: { topicBotId: bot.id } })).toBe(0);
    });
  });
});
