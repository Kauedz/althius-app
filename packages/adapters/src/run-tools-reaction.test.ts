import type * as Db from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "./run-context.js";
import { messagingTools } from "./run-tools-messaging.js";

const db = vi.hoisted(() => ({
  createThreadMessageInTransaction: vi.fn(),
  appendEventInTransaction: vi.fn(),
}));

vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Db>()),
  createThreadMessageInTransaction: db.createThreadMessageInTransaction,
  appendEventInTransaction: db.appendEventInTransaction,
}));

const run = {
  id: "run-1",
  spaceId: "space-1",
  threadId: "thread-1",
  botId: "bot-1",
  trigger: "user",
  sourceMessageId: "msg-person",
};

function context(options: { source?: object | null; messagingChannelRun?: boolean } = {}) {
  const findFirst = vi.fn(async () =>
    options.source === undefined ? { id: "msg-person" } : options.source,
  );
  const notify = vi.fn(async () => undefined);
  const ctx = {
    deps: {
      prisma: {
        message: { findFirst },
        $transaction: async (work: (tx: unknown) => unknown) => work({}),
      },
      events: { notify },
    },
    run,
    thread: { id: "thread-1" },
    source: { messagingChannelRun: options.messagingChannelRun ?? false },
  } as unknown as RunContext;
  return { ctx, findFirst, notify };
}

const call = (args: Record<string, unknown>) =>
  ({ args, effectKey: "fx-1", finish: (result: unknown) => result }) as never;

beforeEach(() => {
  db.createThreadMessageInTransaction.mockReset().mockResolvedValue({ id: "msg-reaction" });
  db.appendEventInTransaction.mockReset().mockResolvedValue({ seq: 7 });
});

describe("react_to_message", () => {
  it("puts the bot's emoji under the person's message that started the turn, marking nothing unread", async () => {
    const { ctx, findFirst, notify } = context();
    const result = await messagingTools.react_to_message!(ctx, call({ emoji: "👍" }));
    expect(result).toEqual({ ok: true });
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "msg-person", threadId: "thread-1", role: "user" },
      select: { id: true },
    });
    expect(db.createThreadMessageInTransaction).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        role: "bot",
        blocks: [{ kind: "text", text: "👍" }],
        replyToMessageId: "msg-person",
        markUnread: false,
        clientNonce: "reaction:run-1",
      }),
    );
    expect(db.appendEventInTransaction).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        type: "thread.message.created",
        payload: expect.objectContaining({ role: "bot", replyToMessageId: "msg-person" }),
      }),
    );
    expect(notify).toHaveBeenCalledWith("thread-1", 7);
  });

  it("refuses an emoji outside the reaction set", async () => {
    const { ctx } = context();
    const result = await messagingTools.react_to_message!(ctx, call({ emoji: "🚀" }));
    expect(result).toMatchObject({ error: expect.stringContaining("👍") });
    expect(db.createThreadMessageInTransaction).not.toHaveBeenCalled();
  });

  it("does nothing when the turn did not start from a message of the person", async () => {
    const { ctx } = context({ source: null });
    const result = await messagingTools.react_to_message!(ctx, call({ emoji: "👍" }));
    expect(result).toMatchObject({ error: expect.any(String) });
    expect(db.createThreadMessageInTransaction).not.toHaveBeenCalled();
  });

  it("stays out of messaging channels, where the app's reactions do not show", async () => {
    const { ctx } = context({ messagingChannelRun: true });
    const result = await messagingTools.react_to_message!(ctx, call({ emoji: "👍" }));
    expect(result).toMatchObject({ error: expect.any(String) });
    expect(db.createThreadMessageInTransaction).not.toHaveBeenCalled();
  });

  it("reacts once per turn: a second call is told it already did", async () => {
    db.createThreadMessageInTransaction.mockRejectedValueOnce(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );
    const { ctx } = context();
    const result = await messagingTools.react_to_message!(ctx, call({ emoji: "👍" }));
    expect(result).toMatchObject({ ok: true, note: expect.any(String) });
  });
});
