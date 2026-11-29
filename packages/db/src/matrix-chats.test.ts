import { describe, expect, it, vi } from "vitest";
import {
  assignInboxThread,
  inboxContactKey,
  listInboxThreadStates,
  markInboxThreadRead,
} from "./accounts-interactions.js";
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
  const targetSequence = {
    updateMany: vi.fn(async () => ({ count: 1 })),
    findMany: vi.fn(async () => [{ id: "seq-1", name: "Acme" }]),
  };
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
      create: { ...data, probeId: null, channel: null, address: null, personMxid: null },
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
      where: { id: { in: ["seq-1"] }, accountId: "acc-1", spaceId: "ws", status: "active" },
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

  it("records a call from the person as a call with no text, which pauses the sequence like a reply", async () => {
    const { prisma, targetInteraction, targetSequence } = setup();
    const call = {
      ...reply,
      text: "Incoming call. Use the WhatsApp app to answer.",
      call: true as const,
    };
    expect(await recordMatrixReply(prisma, call)).toBe("recorded");
    expect(targetInteraction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "call", note: null, origin: "bridge" }),
    });
    expect(targetSequence.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["seq-1"] }, accountId: "acc-1", spaceId: "ws", status: "active" },
      data: { status: "paused", pauseReason: "replied" },
    });
  });

  it("tells the people who follow the contact of what the person sent", async () => {
    const { prisma } = setup();
    const createMany = vi.fn(async () => ({ count: 1 }));
    const withNotices = {
      ...(prisma as object),
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          archivedAt: null,
          assignedUserId: "u1",
          createdByUserId: null,
        })),
      },
      contactWatch: { findMany: vi.fn(async () => []) },
      spaceMember: { findMany: vi.fn(async () => [{ userId: "u1" }]) },
      replyNotice: { createMany },
    } as never;
    expect(await recordMatrixReply(withNotices, reply)).toBe("recorded");
    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: "u1", accountId: "acc-1", contactId: "c-1" })],
      skipDuplicates: true,
    });
  });

  it("records a voice message with no text yet, keeps where it is, and hands it over to be transcribed", async () => {
    const { prisma, targetInteraction } = setup();
    const onAudio = vi.fn();
    const voice = {
      ...reply,
      text: "Voice message.ogg",
      audio: { url: "mxc://althius.local/abc", mimeType: "audio/ogg", durationMs: 4000 },
    };
    expect(await recordMatrixReply(prisma, voice, new Date(), { onAudio })).toBe("recorded");
    expect(targetInteraction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: "message_received",
        note: null,
        mediaUrl: "mxc://althius.local/abc",
        mediaType: "audio/ogg",
        mediaDurationMs: 4000,
      }),
    });
    expect(onAudio).toHaveBeenCalledWith(
      expect.objectContaining({ spaceId: "ws", userId: "u1", url: "mxc://althius.local/abc" }),
    );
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

describe("who wrote a message in a bridged room", () => {
  const person = "@whatsapp_5511987654321:althius.local";
  const owner = "@whatsapp_5511911112222:althius.local";
  const text = { roomId: chat.roomId, text: "Oi" };

  function room(overrides: Record<string, unknown>, loginId: string | null = "5511911112222") {
    const base = setup();
    const matrixChat = {
      findUnique: vi.fn(async () => ({ ...chat, channel: "whatsapp", ...overrides })),
      update: vi.fn(async () => ({})),
    };
    const senderAccount = { findFirst: vi.fn(async () => ({ matrixLoginId: loginId })) };
    const prisma = { ...(base.prisma as object), matrixChat, senderAccount } as never;
    return { ...base, matrixChat, prisma };
  }
  const created = (mock: { create: { mock: { calls: unknown[][] } } }) =>
    (mock.create.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data;

  it("takes what the bridge's name for the person says as theirs, and anyone else's as the owner's", async () => {
    const theirs = room({ personMxid: person });
    await recordMatrixReply(theirs.prisma, { ...text, eventId: "$1", sender: person });
    expect(created(theirs.targetInteraction)).toMatchObject({ kind: "message_received" });
    expect(theirs.targetSequence.updateMany).toHaveBeenCalled();

    const mine = room({ personMxid: person });
    await recordMatrixReply(mine.prisma, { ...text, eventId: "$2", sender: owner });
    expect(created(mine.targetInteraction)).toMatchObject({
      kind: "message_sent",
      origin: "bridge",
      createdByUserId: "u1",
    });
    // Writing from their own phone is no reply: the sequence goes on.
    expect(mine.targetSequence.updateMany).not.toHaveBeenCalled();
  });

  it("knows the person by the number the chat was opened for, and remembers their user", async () => {
    const { prisma, matrixChat, targetInteraction } = room({ address: "+55 11 98765-4321" });
    await recordMatrixReply(prisma, { ...text, eventId: "$3", sender: person });
    expect(created(targetInteraction)).toMatchObject({ kind: "message_received" });
    expect(matrixChat.update).toHaveBeenCalledWith({
      where: { id: "mc-1" },
      data: { personMxid: person },
    });
  });

  it("knows the owner by the login they connected, when the chat does not name the person", async () => {
    const { prisma, targetInteraction, targetSequence } = room({ address: "+5511987654321" });
    await recordMatrixReply(prisma, { ...text, eventId: "$4", sender: owner });
    expect(created(targetInteraction)).toMatchObject({ kind: "message_sent" });
    expect(targetSequence.updateMany).not.toHaveBeenCalled();
  });

  it("matches Brazilian numbers across missing country code or 9th digit", async () => {
    const { prisma, targetInteraction } = room({ address: "(11) 98765-4321" }, "1111112222");
    await recordMatrixReply(prisma, { ...text, eventId: "$4b", sender: owner });
    expect(created(targetInteraction)).toMatchObject({ kind: "message_sent" });

    const contactNo9 = room({ address: "(11) 98765-4321" });
    await recordMatrixReply(contactNo9.prisma, {
      ...text,
      eventId: "$4c",
      sender: "@whatsapp_551187654321:althius.local",
    });
    expect(created(contactNo9.targetInteraction)).toMatchObject({ kind: "message_received" });
  });

  it("knows the owner on LinkedIn by their connected login id when personMxid is missing", async () => {
    const { prisma, targetInteraction, targetSequence } = room(
      { channel: "linkedin", address: "https://linkedin.com/in/rita" },
      "owner-li-42",
    );
    await recordMatrixReply(prisma, {
      ...text,
      eventId: "$4d",
      sender: "@linkedin_owner-li-42:althius.local",
    });
    expect(created(targetInteraction)).toMatchObject({ kind: "message_sent" });
    expect(targetSequence.updateMany).not.toHaveBeenCalled();
  });

  it("keeps taking a sender it cannot place as the person's, so a reply is never lost", async () => {
    const { prisma, targetInteraction } = room({ address: "+5511987654321" }, null);
    await recordMatrixReply(prisma, {
      ...text,
      eventId: "$5",
      sender: "@whatsapp_lid-1234:althius.local",
    });
    expect(created(targetInteraction)).toMatchObject({ kind: "message_received" });
  });
});

describe("rememberMatrixChat with the person's user", () => {
  it("keeps the person's user, and keeps the one it had when opened again without it", async () => {
    const { prisma, matrixChat } = setup();
    const { id: _id, ...data } = chat;
    await rememberMatrixChat(prisma, { ...data, personMxid: "@whatsapp_5511:althius.local" });
    expect(matrixChat.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ personMxid: "@whatsapp_5511:althius.local" }),
        update: expect.objectContaining({ personMxid: "@whatsapp_5511:althius.local" }),
      }),
    );
    await rememberMatrixChat(prisma, data);
    const update = (matrixChat.upsert.mock.calls.at(-1) as unknown as [{ update: object }])[0]
      .update;
    expect(update).not.toHaveProperty("personMxid");
  });
});

describe("inbox thread state persistence (read/unread & owner)", () => {
  const now = new Date("2026-11-22T15:00:00.000Z");

  it("persists read/unread state and conversation owner per (space, account, contactKey, channel)", async () => {
    const upsert = vi.fn(
      async ({
        create,
        update,
      }: {
        where: unknown;
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => ({
        id: "its-1",
        spaceId: "ws",
        accountId: "acc-1",
        contactId: "c-1",
        contactKey: "c-1",
        channel: "whatsapp",
        lastReadAt:
          "lastReadAt" in update
            ? (update.lastReadAt as Date | null)
            : ((create.lastReadAt as Date | null) ?? null),
        assignedUserId:
          "assignedUserId" in update
            ? (update.assignedUserId as string | null)
            : ((create.assignedUserId as string | null) ?? null),
        assignedUser:
          ("assignedUserId" in update ? update.assignedUserId : create.assignedUserId) === "u-2"
            ? { name: "Bruno" }
            : null,
        createdAt: now,
        updatedAt: now,
      }),
    );
    const findMany = vi.fn(async () => [
      {
        id: "its-1",
        spaceId: "ws",
        accountId: "acc-1",
        contactId: "c-1",
        contactKey: "c-1",
        channel: "whatsapp",
        lastReadAt: now,
        assignedUserId: "u-2",
        assignedUser: { name: "Bruno" },
        createdAt: now,
        updatedAt: now,
      },
    ]);
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findFirst: vi.fn(async () => ({ id: "c-1" })) },
      spaceMember: { findFirst: vi.fn(async () => ({ userId: "u-2" })) },
      inboxThreadState: { upsert, findMany },
    } as never;

    expect(inboxContactKey("c-1")).toBe("c-1");
    expect(inboxContactKey(null)).toBe("__none__");

    const markedRead = await markInboxThreadRead(
      prisma,
      "ws",
      "u-1",
      { accountId: "acc-1", contactId: "c-1", channel: "whatsapp", read: true },
      now,
    );
    expect(markedRead).toEqual({
      ok: true,
      value: {
        id: "its-1",
        accountId: "acc-1",
        contactId: "c-1",
        channel: "whatsapp",
        lastReadAt: now.toISOString(),
        assignedUserId: null,
        assignedUserName: null,
        updatedAt: now.toISOString(),
      },
    });

    const markedUnread = await markInboxThreadRead(
      prisma,
      "ws",
      "u-1",
      { accountId: "acc-1", contactId: "c-1", channel: "whatsapp", read: false },
      now,
    );
    expect(markedUnread.ok && markedUnread.value.lastReadAt).toBeNull();

    const assigned = await assignInboxThread(prisma, "ws", {
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      assignedUserId: "u-2",
    });
    expect(assigned).toEqual({
      ok: true,
      value: expect.objectContaining({
        accountId: "acc-1",
        contactId: "c-1",
        channel: "whatsapp",
        assignedUserId: "u-2",
        assignedUserName: "Bruno",
      }),
    });

    const listed = await listInboxThreadStates(prisma, "ws", "acc-1");
    expect(listed).toHaveLength(1);
    expect(listed[0]?.assignedUserName).toBe("Bruno");
  });
});
