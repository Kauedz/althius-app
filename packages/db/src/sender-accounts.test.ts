import { describe, expect, it, vi } from "vitest";
import {
  applySenderStatus,
  completeSenderAttempt,
  connectedMailbox,
  listSenderAccounts,
  matrixLoginFor,
  reconcileSenderAccounts,
  removeSenderAccount,
  saveMatrixAccount,
  senderAccountFor,
  senderMatrixLogins,
  senderUnipileIds,
  startSenderAttempt,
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

describe("starting an attempt", () => {
  it("opens a pending attempt with a UUID state and drops the abandoned ones", async () => {
    const { prisma, sender } = setup();
    const started = await startSenderAttempt(prisma, "ws", "user-1", "whatsapp");
    expect(started.attemptId).toMatch(UUID);
    expect(started.reconnectAccountId).toBeNull();
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        purpose: "sequence",
        unipileAccountId: null,
      },
    });
    expect(sender.create).toHaveBeenCalledWith({
      data: {
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        status: "pending",
        attemptId: started.attemptId,
      },
    });
  });

  it("reconnects the account the person already has, under a new state", async () => {
    const { prisma, sender } = setup({
      findFirst: vi.fn(async () => ({ id: "sa-1", unipileAccountId: "uni-1" })),
    });
    const started = await startSenderAttempt(prisma, "ws", "user-1", "linkedin", true);
    expect(started.reconnectAccountId).toBe("uni-1");
    expect(sender.update).toHaveBeenCalledWith({
      where: { id: "sa-1" },
      data: { attemptId: started.attemptId },
    });
    expect(sender.create).not.toHaveBeenCalled();
  });

  it("has nothing to reconnect when the person has no account", async () => {
    const { prisma } = setup();
    const started = await startSenderAttempt(prisma, "ws", "user-1", "linkedin", true);
    expect(started.reconnectAccountId).toBeNull();
    expect(started.attemptId).toMatch(UUID);
  });
});

describe("finishing an attempt", () => {
  it("connects the account of the attempt and replaces the person's earlier one", async () => {
    const { prisma, sender } = setup({
      findFirst: vi.fn(async () => ({
        id: "sa-2",
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        status: "pending",
      })),
    });
    expect(
      await completeSenderAttempt(prisma, { attemptId: "att-1", unipileAccountId: "uni-9" }, NOW),
    ).toBe("completed");
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        purpose: "sequence",
        id: { not: "sa-2" },
      },
    });
    expect(sender.update).toHaveBeenCalledWith({
      where: { id: "sa-2" },
      data: { unipileAccountId: "uni-9", status: "connected", connectedAt: NOW },
    });
  });

  it("keeps the account pending until it is ready, as WhatsApp is only after its first sync", async () => {
    const { prisma, sender } = setup({
      findFirst: vi.fn(async () => ({
        id: "sa-2",
        spaceId: "ws",
        userId: "user-1",
        channel: "whatsapp",
        status: "pending",
      })),
    });
    await completeSenderAttempt(
      prisma,
      { attemptId: "att-1", unipileAccountId: "uni-9", ready: false },
      NOW,
    );
    expect(sender.update).toHaveBeenCalledWith({
      where: { id: "sa-2" },
      data: { unipileAccountId: "uni-9", status: "pending", connectedAt: NOW },
    });
  });

  it("ignores an attempt nobody opened", async () => {
    const { prisma, sender } = setup();
    expect(
      await completeSenderAttempt(prisma, { attemptId: "unknown", unipileAccountId: "uni-9" }, NOW),
    ).toBe("ignored");
    expect(sender.update).not.toHaveBeenCalled();
  });
});

describe("what the account is doing", () => {
  it("says an account that dropped needs attention and pauses what depended on it", async () => {
    const { prisma, sender, sequences } = setup({
      findFirst: vi.fn(async () => ({
        id: "sa-1",
        spaceId: "ws",
        userId: "user-1",
        channel: "email",
        status: "connected",
      })),
    });
    expect(await applySenderStatus(prisma, "uni-1", "attention")).toEqual({
      changed: true,
      lost: true,
    });
    expect(sender.update).toHaveBeenCalledWith({
      where: { id: "sa-1" },
      data: { status: "attention" },
    });
    expect(sequences.updateMany).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        approvedByUserId: "user-1",
        status: "active",
        steps: { some: { channel: "email", status: "pending" } },
      },
      data: { status: "paused", pauseReason: "sender_lost" },
    });
  });

  it("brings an account back without touching any sequence", async () => {
    const { prisma, sequences } = setup({
      findFirst: vi.fn(async () => ({
        id: "sa-1",
        spaceId: "ws",
        userId: "user-1",
        channel: "email",
        status: "attention",
      })),
    });
    expect(await applySenderStatus(prisma, "uni-1", "connected")).toEqual({
      changed: true,
      lost: false,
    });
    expect(sequences.updateMany).not.toHaveBeenCalled();
  });

  it("does not know an account it never connected", async () => {
    const { prisma, sender } = setup();
    expect(await applySenderStatus(prisma, "stranger", "attention")).toEqual({
      changed: false,
      lost: false,
    });
    expect(sender.update).not.toHaveBeenCalled();
  });
});

describe("finding an account", () => {
  it("only hands out a connected account of that person for that channel", async () => {
    const { prisma, sender } = setup({
      findFirst: vi.fn(async () => ({ unipileAccountId: "uni-1" })),
    });
    expect(await senderAccountFor(prisma, "ws", "user-1", "email")).toBe("uni-1");
    expect(sender.findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "user-1",
        channel: "email",
        purpose: "sequence",
        status: "connected",
        unipileAccountId: { not: null },
      },
      select: { unipileAccountId: true },
    });
    const none = setup();
    expect(await senderAccountFor(none.prisma, "ws", "user-1", "email")).toBeNull();
  });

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
  it("removes the rows, pauses what depended on them and hands back the Unipile ids", async () => {
    const { prisma, sender, sequences } = setup({
      findMany: vi.fn(async () => [{ unipileAccountId: "uni-1" }, { unipileAccountId: null }]),
    });
    expect(await removeSenderAccount(prisma, "ws", "user-1", "whatsapp")).toEqual(["uni-1"]);
    expect(sender.deleteMany).toHaveBeenCalledWith({
      where: { spaceId: "ws", userId: "user-1", channel: "whatsapp", purpose: "sequence" },
    });
    expect(sequences.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("reconciling by hand, for where the webhook cannot reach", () => {
  const attempt = (channel: string, attemptId: string, createdAt = "2026-11-01T11:59:00.000Z") => ({
    id: `sa-${attemptId}`,
    channel,
    attemptId,
    createdAt: new Date(createdAt),
    spaceId: "ws",
    userId: "user-1",
  });
  const account = (
    id: string,
    provider: string,
    createdAt: string | null = "2026-11-01T12:00:10.000Z",
  ) => ({
    id,
    provider,
    state: "connected" as const,
    createdAt,
  });
  const run = (
    pending: ReturnType<typeof attempt>[],
    accounts: ReturnType<typeof account>[],
    used: string[] = [],
  ) => {
    const found = setup({
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        where.unipileAccountId === null
          ? pending
          : used.map((unipileAccountId) => ({ unipileAccountId })),
      ),
      findFirst: vi.fn(async ({ where }: { where: { attemptId: string } }) =>
        pending.find((row) => row.attemptId === where.attemptId),
      ),
    });
    return {
      ...found,
      done: reconcileSenderAccounts(found.prisma, "ws", "user-1", accounts, NOW),
    };
  };

  it("claims the one new account when only one attempt is waiting for that channel", async () => {
    const { done, sender } = run([attempt("linkedin", "att-1")], [account("uni-7", "LINKEDIN")]);
    expect(await done).toBe(1);
    expect(sender.update).toHaveBeenCalledWith({
      where: { id: "sa-att-1" },
      data: { unipileAccountId: "uni-7", status: "connected", connectedAt: NOW },
    });
  });

  it("does not guess when two people are waiting for the same channel", async () => {
    const { done, sender } = run(
      [attempt("linkedin", "att-1"), attempt("linkedin", "att-2")],
      [account("uni-7", "LINKEDIN")],
    );
    expect(await done).toBe(0);
    expect(sender.update).not.toHaveBeenCalled();
  });

  it("does not guess among several new accounts", async () => {
    const { done } = run(
      [attempt("linkedin", "att-1")],
      [account("uni-7", "LINKEDIN"), account("uni-8", "LINKEDIN")],
    );
    expect(await done).toBe(0);
  });

  it("leaves alone accounts already used, of another provider, or older than the attempt", async () => {
    const { done } = run(
      [attempt("whatsapp", "att-1")],
      [
        account("uni-used", "WHATSAPP"),
        account("uni-mail", "GOOGLE"),
        account("uni-old", "WHATSAPP", "2026-11-01T10:00:00.000Z"),
      ],
      ["uni-used"],
    );
    expect(await done).toBe(0);
  });

  it("reads e-mail from Google, Outlook or IMAP accounts", async () => {
    for (const provider of ["GOOGLE", "OUTLOOK", "IMAP", "google", "imap"]) {
      const { done } = run([attempt("email", "att-1")], [account("uni-m", provider)]);
      expect(await done).toBe(1);
    }
  });
});

describe("what to delete at Unipile", () => {
  it("lists the Unipile ids of the person's rows for the channel", async () => {
    const { prisma, sender } = setup({
      findMany: vi.fn(async () => [{ unipileAccountId: "uni-1" }, { unipileAccountId: null }]),
    });
    expect(await senderUnipileIds(prisma, "ws", "user-1", "whatsapp")).toEqual(["uni-1"]);
    expect(sender.findMany).toHaveBeenCalledWith({
      where: { spaceId: "ws", userId: "user-1", channel: "whatsapp", purpose: "sequence" },
      select: { unipileAccountId: true },
    });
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

  it("looks only at the person's own connected Gmail in the space", async () => {
    const prisma = prismaWith(null) as unknown as {
      connection: { findFirst: ReturnType<typeof vi.fn> };
    };
    await connectedMailbox(prisma as never, "ws", "user-1");
    expect(prisma.connection.findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: "ws",
        userId: "user-1",
        connectorId: "composio",
        provider: "gmail",
        status: "connected",
      },
      select: { createdAt: true },
    });
  });
});
