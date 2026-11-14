import type { Actor } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { ThreadTarget } from "./thread-target.js";
import { markThreadRead, reactToThreadMessage, sendThreadMessage } from "./thread-target.js";

const members = [
  { bot: { id: "bot-a", name: "Alpha", color: null } },
  { bot: { id: "bot-b", name: "Beta", color: null } },
];

const target = {
  kind: "group",
  groupId: "group-1",
  groupName: "Group",
  threadId: "thread-1",
  ownerUserId: "creator",
  members: [],
  memberBotIds: ["bot-a", "bot-b"],
} satisfies ThreadTarget;

const colleague = { spaceId: "space-1", userId: "colleague" } as Actor;

/** A group send as a person sees it: `people` are the others sharing the group. */
function groupSend(options: { people: Array<{ userId: string }>; activeRuns?: unknown[] }) {
  const runCreate = vi.fn(async ({ data }: { data: { botId: string } }) => ({
    id: `run-${data.botId}`,
    taskId: `task-${data.botId}`,
    botId: data.botId,
    status: "queued",
  }));
  const runFindMany = vi.fn(async (_query: { where: Record<string, unknown> }) => [] as unknown[]);
  runFindMany.mockResolvedValueOnce(options.activeRuns ?? []);
  const messageCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "msg-1",
    seq: 1,
    createdAt: new Date(),
    ...data,
  }));
  const eventCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "event-1",
    seq: 1,
    createdAt: new Date(),
    ...data,
  }));
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: "group-1" }]),
    thread: {
      update: vi.fn(async ({ data }: { data: { nextMessageSeq?: unknown } }) =>
        data.nextMessageSeq
          ? { nextMessageSeq: 2, groupId: "group-1", userId: "creator" }
          : { nextEventSeq: 1 },
      ),
    },
    chatGroupPerson: { updateMany: vi.fn() },
    message: {
      create: messageCreate,
      update: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    run: {
      findMany: runFindMany,
      create: runCreate,
      findUnique: vi.fn().mockResolvedValue({ status: "queued", startedAt: null }),
    },
    task: {
      create: vi.fn(async ({ data }: { data: { botId: string } }) => ({
        id: `task-${data.botId}`,
      })),
    },
    event: { create: eventCreate },
    steeringMessage: { create: vi.fn() },
    chatGroup: {
      findFirst: vi.fn().mockResolvedValue({ id: "group-1", people: options.people, members }),
      update: vi.fn().mockResolvedValue({ id: "group-1" }),
    },
  };
  const prisma = {
    message: { findUnique: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  } as unknown as PrismaClient;
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const send = (text: string, mentions?: Array<{ kind: "bot"; id: string }>) =>
    sendThreadMessage(
      {
        prisma,
        events: { notify: vi.fn().mockResolvedValue(undefined) } as never,
        jobs: { enqueue } as never,
      },
      colleague,
      target,
      { text, mentions, clientNonce: `nonce-${text}` },
    );
  return { tx, send, enqueue, runCreate, messageCreate, eventCreate };
}

describe("a group shared by several people", () => {
  it("wakes no bot for a message between the people", async () => {
    const { send, runCreate, tx, enqueue, eventCreate } = groupSend({
      people: [{ userId: "colleague" }],
    });
    await send("lunch at noon?");
    expect(runCreate).not.toHaveBeenCalled();
    expect(tx.task.create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    // The message is still saved, filed under a member, for the people to read.
    expect(eventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "thread.message.created", botId: "bot-a" }),
    });
  });

  it("records who wrote each message", async () => {
    const { send, messageCreate, eventCreate } = groupSend({ people: [{ userId: "colleague" }] });
    await send("lunch at noon?");
    expect(messageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ authorUserId: "colleague" }),
    });
    expect(eventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        payload: expect.objectContaining({ authorUserId: "colleague" }),
      }),
    });
  });

  it("wakes only the bot a message names, in the name of the person who named it", async () => {
    const { send, runCreate, tx } = groupSend({ people: [{ userId: "colleague" }] });
    await send("@Beta summarise this");
    expect(runCreate).toHaveBeenCalledTimes(1);
    expect(runCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ botId: "bot-b", userId: "colleague", trigger: "user" }),
    });
    expect(tx.task.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ botId: "bot-b", userId: "colleague" }),
    });
  });

  it("wakes every bot for @everyone, and never a person", async () => {
    const { send, runCreate } = groupSend({ people: [{ userId: "colleague" }] });
    await send("@everyone status?");
    expect(runCreate.mock.calls.map(([call]) => call.data.botId).sort()).toEqual([
      "bot-a",
      "bot-b",
    ]);
  });

  it("still wakes the first bot when nobody else shares the group", async () => {
    const { send, runCreate, messageCreate } = groupSend({ people: [] });
    await send("hello team");
    expect(runCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ botId: "bot-a" }) });
    // Nothing to tell apart in a group that is only yours.
    expect(messageCreate.mock.calls[0]![0].data.authorUserId).toBeUndefined();
  });

  it("never steers or answers a turn that belongs to another person", async () => {
    const { send, runCreate, tx, runFindMany } = (() => {
      const harness = groupSend({ people: [{ userId: "colleague" }] });
      return { ...harness, runFindMany: harness.tx.run.findMany };
    })();
    await send("@Beta and me?");
    // The runs it considers for steering are the sender's own.
    const [, activeQuery] = runFindMany.mock.calls;
    expect(activeQuery?.[0].where).toMatchObject({ userId: "colleague", botId: { in: ["bot-b"] } });
    expect(tx.steeringMessage.create).not.toHaveBeenCalled();
    expect(runCreate).toHaveBeenCalledTimes(1);
  });

  it("hears a plain reply to a question a bot asked that person", async () => {
    const { send, tx, runFindMany } = (() => {
      const harness = groupSend({ people: [{ userId: "colleague" }] });
      return { ...harness, runFindMany: harness.tx.run.findMany };
    })();
    // The first lookup finds the bot waiting on this person; the second, its live runs.
    runFindMany.mockReset();
    runFindMany.mockResolvedValueOnce([{ botId: "bot-b" }]).mockResolvedValue([]);
    await send("Paris");
    expect(runFindMany.mock.calls[0]![0].where).toMatchObject({
      userId: "colleague",
      status: "waiting_input",
    });
    expect(tx.run.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ botId: "bot-b", userId: "colleague" }),
    });
  });

  it("does not let a reaction wake a bot", async () => {
    const harness = groupSend({ people: [{ userId: "colleague" }] });
    const tx = harness.tx as unknown as Record<string, Record<string, unknown>>;
    tx.message!.findFirst = vi
      .fn()
      .mockResolvedValue({ id: "parent", seq: 1, role: "bot", botId: "bot-a", runId: "run-old" });
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaClient;
    const enqueue = vi.fn();
    await reactToThreadMessage({ prisma, jobs: { enqueue } as never }, colleague, target, {
      messageId: "parent",
      reaction: "👍",
      clientNonce: "reaction-1",
      mayStartTurn: true,
    });
    expect(harness.runCreate).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("a person's own read position in a shared group", () => {
  function reading(unread: boolean, lastReadSeq: number) {
    const personUpdate = vi.fn();
    const threadUpdateMany = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      thread: { findUnique: vi.fn().mockResolvedValue({ nextMessageSeq: 8 }) },
      chatGroupPerson: {
        findUnique: vi.fn().mockResolvedValue({ unread, lastReadSeq }),
        update: personUpdate,
      },
    };
    const prisma = {
      chatGroupPerson: { findUnique: vi.fn().mockResolvedValue({ id: "person-1" }) },
      thread: { updateMany: threadUpdateMany },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaClient;
    return { prisma, personUpdate, threadUpdateMany };
  }

  it("moves their own marker, not the thread's", async () => {
    const { prisma, personUpdate, threadUpdateMany } = reading(true, 3);
    await expect(markThreadRead(prisma, colleague, target)).resolves.toBe(3);
    expect(personUpdate).toHaveBeenCalledWith({
      where: { groupId_userId: { groupId: "group-1", userId: "colleague" } },
      data: { unread: false, lastReadSeq: 7 },
    });
    expect(threadUpdateMany).not.toHaveBeenCalled();
  });

  it("does nothing when they have already read everything", async () => {
    const { prisma, personUpdate } = reading(false, 7);
    await expect(markThreadRead(prisma, colleague, target)).resolves.toBeNull();
    expect(personUpdate).not.toHaveBeenCalled();
  });
});
