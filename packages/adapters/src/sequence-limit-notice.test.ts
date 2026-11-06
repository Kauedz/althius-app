import { describe, expect, it, vi } from "vitest";
import { announceLimitHits } from "./sequence-limit-notice.js";

const hit = {
  category: "whatsapp" as const,
  scope: "day" as const,
  day: "2026-11-09",
  spaceId: "ws",
  userId: "u1",
};

function setup(thread: { id: string; botId: string | null } | null = { id: "t1", botId: "orb" }) {
  const findFirst = vi.fn(async () => thread);
  const create = vi.fn(async (_prisma: unknown, _input: unknown) => ({ seq: 7 }));
  const notify = vi.fn(async () => {});
  return {
    deps: {
      prisma: { thread: { findFirst } } as never,
      events: { notify },
      create: create as never,
    },
    findFirst,
    create,
    notify,
  };
}

describe("announceLimitHits", () => {
  it("says it as the Orb, in the person's own conversation with it, and tells the screen", async () => {
    const { deps, findFirst, create, notify } = setup();
    expect(await announceLimitHits(deps, [hit])).toBe(1);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "u1",
        bot: { spawnKey: "onboarding:first", archivedAt: null },
      },
      select: { id: true, botId: true },
    });
    expect(create.mock.calls[0]![1]).toMatchObject({
      threadId: "t1",
      role: "bot",
      botId: "orb",
      clientNonce: "sequence-limit:u1:whatsapp:day:2026-11-09",
      blocks: [{ kind: "text", text: expect.stringContaining("limite de 30 mensagens por dia") }],
    });
    expect(notify).toHaveBeenCalledWith("t1", 7);
  });

  it("does not say it twice: the database refuses a second message with the same key", async () => {
    const { deps, create } = setup();
    create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await announceLimitHits(deps, [hit])).toBe(0);
  });

  it("says nothing to a person who has no conversation with the Orb", async () => {
    const { deps, create } = setup(null);
    expect(await announceLimitHits(deps, [hit])).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it("lets any other failure be seen", async () => {
    const { deps, create } = setup();
    create.mockRejectedValueOnce(new Error("database down"));
    await expect(announceLimitHits(deps, [hit])).rejects.toThrow("database down");
  });
});
