import { describe, expect, it, vi } from "vitest";
import {
  connectedMailbox,
  listSenderAccounts,
  matrixLoginFor,
  removeSenderAccount,
  saveMatrixAccount,
  senderMatrixLogins,
} from "./sender-accounts.js";

const NOW = new Date("2026-11-01T12:00:00.000Z");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function setup(overrides: Record<string, unknown> = {}) {
  const sender = {
    findFirst: vi.fn(async () => null as unknown),
    findMany: vi.fn(async () => [] as unknown[]),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "sa-new",
      ...data,
    })),
    update: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    ...overrides,
  };
  const sequences = { updateMany: vi.fn(async () => ({ count: 1 })) };
  return {
    sender,
    sequences,
    prisma: { senderAccount: sender, targetSequence: sequences } as never,
  };
}

describe("finding an account", () => {
  it("lists the newest account of each channel with its state", async () => {
    const { prisma } = setup({
      findMany: vi.fn(async () => [
        { channel: "email", status: "connected", connectedAt: NOW },
        { channel: "email", status: "pending", connectedAt: null },
        { channel: "linkedin", status: "attention", connectedAt: NOW },
      ]),
    });
    expect(await listSenderAccounts(prisma, "ws", "user-1")).toEqual([
      { channel: "email", status: "connected", connectedAt: NOW.toISOString() },
      { channel: "linkedin", status: "attention", connectedAt: NOW.toISOString() },
    ]);
  });
});

describe("removing an account", () => {
  it("removes the rows and pauses what depended on them", async () => {
    const { prisma, sender, sequences } = setup();
    await removeSenderAccount(prisma, "ws", "user-1", "whatsapp");
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: { spaceId: "ws", userId: "user-1", channel: "whatsapp", purpose: "sequence" },
    });
    expect(sequences.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("a Matrix bridge account", () => {
  it("replaces the person's earlier accounts for the channel and records the accepted risk", async () => {
    const { prisma, sender } = setup();
    await saveMatrixAccount(prisma, "ws", "user-1", "whatsapp", "login-9", NOW);
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: { spaceId: "ws", userId: "user-1", channel: "whatsapp", purpose: "sequence" },
    });
    expect(sender.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        status: "connected",
        matrixLoginId: "login-9",
        riskAcceptedAt: NOW,
        connectedAt: NOW,
        attemptId: expect.stringMatching(UUID),
      }),
    });
  });

  it("sends from the connected login, or from none", async () => {
    const found = setup({ findFirst: vi.fn(async () => ({ matrixLoginId: "login-9" })) });
    expect(await matrixLoginFor(found.prisma, "ws", "user-1", "whatsapp")).toBe("login-9");
    const args = found.sender.findFirst.mock.calls[0] as unknown as [{ where: unknown }];
    expect(args[0].where).toEqual({
      spaceId: "ws",
      userId: "user-1",
      channel: "whatsapp",
      purpose: "sequence",
      status: "connected",
      matrixLoginId: { not: null },
    });
    expect(await matrixLoginFor(setup().prisma, "ws", "user-1", "whatsapp")).toBeNull();
  });

  it("keeps the hidden-customer WhatsApp apart from the sequence sender", async () => {
    const { prisma, sender } = setup();
    await saveMatrixAccount(prisma, "ws", "user-1", "whatsapp", "login-p", NOW, "signal_probe");
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: { spaceId: "ws", userId: "user-1", channel: "whatsapp", purpose: "signal_probe" },
    });
    expect(sender.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ purpose: "signal_probe", matrixLoginId: "login-p" }),
    });
    await listSenderAccounts(prisma, "ws", "user-1");
    expect(sender.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { spaceId: "ws", userId: "user-1", purpose: "sequence" } }),
    );
  });

  it("lists the bridge logins of the person, leaving the rows without one out", async () => {
    const { prisma } = setup({
      findMany: vi.fn(async () => [{ matrixLoginId: "a" }, { matrixLoginId: null }]),
    });
    expect(await senderMatrixLogins(prisma, "ws", "user-1", "linkedin")).toEqual(["a"]);
  });
});

describe("a mailbox connected through Composio", () => {
  const prismaWith = (row: unknown) =>
    ({ connection: { findFirst: vi.fn(async () => row) } }) as never;

  it("is the person's e-mail account", async () => {
    expect(await connectedMailbox(prismaWith({ createdAt: NOW }), "ws", "user-1")).toEqual({
      channel: "email",
      status: "connected",
      connectedAt: NOW.toISOString(),
    });
  });

  it("is nothing when the person has not connected one", async () => {
    expect(await connectedMailbox(prismaWith(null), "ws", "user-1")).toBeNull();
  });

  it("looks only at the person's own connected Gmail or Outlook in the space", async () => {
    const prisma = prismaWith(null) as unknown as {
      connection: { findFirst: ReturnType<typeof vi.fn> };
    };
    await connectedMailbox(prisma as never, "ws", "user-1");
    expect(prisma.connection.findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "user-1",
        connectorId: "composio",
        provider: { in: ["gmail", "outlook"] },
        status: "connected",
      },
      select: { createdAt: true },
    });
  });
});
