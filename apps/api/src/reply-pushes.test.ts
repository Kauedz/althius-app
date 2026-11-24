import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ claim: vi.fn() }));
vi.mock("@althius/db", () => ({
  claimReplyNoticePushes: db.claim,
  runAsSystem: (_reason: string, fn: () => unknown) => fn(),
}));

import { deliverReplyNotices } from "./reply-pushes.js";

const notice = (over: Record<string, unknown> = {}) => ({
  id: "n-1",
  spaceId: "ws",
  userId: "u1",
  accountId: "acc-1",
  contactId: "c-1",
  account: { name: "Lavivi Engenharia" },
  contact: { name: "Larissa Santos" },
  interaction: { kind: "message_received", channel: "whatsapp", note: "Eu tô agoniada" },
  ...over,
});

beforeEach(() => db.claim.mockReset());

describe("deliverReplyNotices", () => {
  it("pushes the person's own words, and a call as the channel, once per notice taken", async () => {
    db.claim.mockResolvedValue([
      notice(),
      notice({
        id: "n-2",
        interaction: { kind: "call", channel: "whatsapp", note: null },
      }),
    ]);
    const send = vi.fn(async () => undefined);
    const notify = vi.fn(async () => undefined);
    await deliverReplyNotices({
      prisma: {} as never,
      notifications: { send } as never,
      accountEvents: { notify },
    });
    expect(send).toHaveBeenCalledWith(
      {
        kind: "reply",
        title: "Larissa Santos · Lavivi Engenharia",
        body: "Eu tô agoniada",
        threadId: "reply:c-1",
      },
      expect.objectContaining({ spaceId: "ws", userId: "u1" }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ body: "☎ WhatsApp" }),
      expect.anything(),
    );
    // The open account pages of the space read the new reply once.
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith("ws");
  });

  it("only refreshes the pages when there is no way to push", async () => {
    db.claim.mockResolvedValue([notice()]);
    const notify = vi.fn(async () => undefined);
    await deliverReplyNotices({ prisma: {} as never, accountEvents: { notify } });
    expect(notify).toHaveBeenCalledWith("ws");
  });
});
