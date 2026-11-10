import { describe, expect, it, vi } from "vitest";
import { recordMatrixReply, rememberMatrixChat } from "./matrix-chats.js";

const chat = {
  id: "mc-1",
  spaceId: "ws",
  userId: "u1",
  accountId: "acc-1",
  contactId: "c-1",
  roomId: "!r:althius.local",
};

function setup({ known = true, seen = false, archived = false } = {}) {
  const matrixChat = {
    findUnique: vi.fn(async () => (known ? chat : null)),
    upsert: vi.fn(async () => chat),
  };
  const matrixEventSeen = {
    create: vi.fn(async () => {
      if (seen) throw Object.assign(new Error("unique"), { code: "P2002" });
      return {};
    }),
  };
  const targetAccount = {
    findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: archived ? new Date() : null })),
  };
  const targetContact = { findFirst: vi.fn(async () => ({ id: "c-1" })) };
  const targetInteraction = { create: vi.fn(async ({ data }: { data: unknown }) => data) };
  const targetSequence = { updateMany: vi.fn(async () => ({ count: 1 })) };
  return {
    matrixChat,
    matrixEventSeen,
    targetInteraction,
    targetSequence,
    prisma: {
      matrixChat,
      matrixEventSeen,
      targetAccount,
      targetContact,
      targetInteraction,
      targetSequence,
    } as never,
  };
}

describe("rememberMatrixChat", () => {
  it("keeps one row per room, updating who it belongs to", async () => {
    const { prisma, matrixChat } = setup();
    const { id: _id, ...data } = chat;
    await rememberMatrixChat(prisma, data);
    expect(matrixChat.upsert).toHaveBeenCalledWith({
      where: { roomId: "!r:althius.local" },
      create: { ...data, probeId: null, channel: null, address: null },
      update: {
        userId: "u1",
        accountId: "acc-1",
        contactId: "c-1",
        probeId: null,
        channel: null,
        address: null,
      },
    });
  });

  it("keeps the channel and the address the chat talks on", async () => {
    const { prisma, matrixChat } = setup();
    const { id: _id, ...data } = chat;
    await rememberMatrixChat(prisma, { ...data, channel: "whatsapp", address: "(11) 98765-4321" });
    expect(matrixChat.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ channel: "whatsapp", address: "(11) 98765-4321" }),
        update: expect.objectContaining({ channel: "whatsapp", address: "(11) 98765-4321" }),
      }),
    );
  });
});

describe("recordMatrixReply", () => {
  const reply = { roomId: "!r:althius.local", eventId: "$e1", text: "  Sim, vamos falar!  " };

  it("records a reply on the account's history and pauses its running sequence", async () => {
    const { prisma, targetInteraction, targetSequence } = setup();
    expect(await recordMatrixReply(prisma, reply)).toBe("recorded");
    expect(targetInteraction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: "ws",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "message_received",
        note: "Sim, vamos falar!",
      }),
    });
    expect(targetSequence.updateMany).toHaveBeenCalledWith({
      where: { accountId: "acc-1", spaceId: "ws", status: "active" },
      data: { status: "paused", pauseReason: "replied" },
    });
  });

  it("records a reply on the chat's channel and address, as one that came in through the bridge", async () => {
    const { prisma, targetInteraction } = setup();
    const matrixChat = {
      findUnique: vi.fn(async () => ({ ...chat, channel: "whatsapp", address: "+5511987654321" })),
    };
    const withChannel = { ...(prisma as object), matrixChat } as never;
    expect(await recordMatrixReply(withChannel, reply)).toBe("recorded");
    expect(targetInteraction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: "message_received",
        channel: "whatsapp",
        address: "+5511987654321",
        origin: "bridge",
      }),
    });
  });

  it("records a reply from a chat saved before the channel was kept without one", async () => {
    const { prisma, targetInteraction } = setup();
    await recordMatrixReply(prisma, reply);
    expect(targetInteraction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ channel: null, address: null, origin: "bridge" }),
    });
  });

  it("keeps only the start of a long reply", async () => {
    const { prisma, targetInteraction } = setup();
    await recordMatrixReply(prisma, { ...reply, text: "a".repeat(2000) });
    const data = (
      targetInteraction.create.mock.calls[0] as unknown as [{ data: { note: string } }]
    )[0].data;
    expect(data.note).toHaveLength(300);
  });

  it("leaves a room Althius did not open alone", async () => {
    const { prisma, matrixEventSeen, targetInteraction } = setup({ known: false });
    expect(await recordMatrixReply(prisma, reply)).toBe("unknown_room");
    expect(matrixEventSeen.create).not.toHaveBeenCalled();
    expect(targetInteraction.create).not.toHaveBeenCalled();
  });

  it("skips an event it already handled", async () => {
    const { prisma, targetInteraction } = setup({ seen: true });
    expect(await recordMatrixReply(prisma, reply)).toBe("duplicate");
    expect(targetInteraction.create).not.toHaveBeenCalled();
  });

  it("ignores a reply on an archived account", async () => {
    const { prisma, targetInteraction } = setup({ archived: true });
    expect(await recordMatrixReply(prisma, reply)).toBe("ignored");
    expect(targetInteraction.create).not.toHaveBeenCalled();
  });
});

describe("a reply in a hidden-customer test's room", () => {
  it("goes on the test, never on the account's history, and pauses nothing", async () => {
    const base = setup();
    const signalProbe = {
      findUnique: vi.fn(async () => ({
        id: "pr-1",
        status: "sent",
        replies: [],
        firstReplyAt: null,
      })),
      update: vi.fn(async () => ({})),
    };
    const matrixChat = { findUnique: vi.fn(async () => ({ ...chat, probeId: "pr-1" })) };
    const prisma = {
      ...(base.prisma as object),
      matrixChat,
      signalProbe,
    } as never;
    const at = new Date("2026-11-05T12:30:00.000Z");
    expect(
      await recordMatrixReply(prisma, { roomId: chat.roomId, eventId: "$p1", text: " Olá! " }, at),
    ).toBe("probe");
    expect(signalProbe.update).toHaveBeenCalledWith({
      where: { id: "pr-1" },
      data: {
        replies: [{ at: at.toISOString(), text: "Olá!" }],
        status: "replied",
        firstReplyAt: at,
      },
    });
    expect(base.targetInteraction.create).not.toHaveBeenCalled();
    expect(base.targetSequence.updateMany).not.toHaveBeenCalled();
  });
});
