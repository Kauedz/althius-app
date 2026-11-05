import { describe, expect, it, vi } from "vitest";
import { createSignal } from "./accounts.js";
import { claimProbeForSend, probeLimitFor, probeMetrics, scoreProbe } from "./signal-probes.js";

const NOW = new Date("2026-11-05T15:00:00.000Z");

describe("hidden-customer limits", () => {
  it("stops at ten tests a month in the workspace", async () => {
    const prisma = {
      signalProbe: { count: vi.fn(async () => 10), findFirst: vi.fn(async () => null) },
    } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBe("monthly_limit");
  });

  it("tests the same account once in 90 days", async () => {
    const findFirst = vi.fn(async () => ({ id: "old" }));
    const prisma = { signalProbe: { count: vi.fn(async () => 3), findFirst } } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBe("account_cooldown");
    const where = (findFirst.mock.calls[0] as unknown as [{ where: { sentAt: { gte: Date } } }])[0]
      .where;
    expect(NOW.getTime() - where.sentAt.gte.getTime()).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it("lets a test go when both limits allow", async () => {
    const prisma = {
      signalProbe: { count: vi.fn(async () => 9), findFirst: vi.fn(async () => null) },
    } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBeNull();
  });
});

describe("sending an approved test", () => {
  it("claims a proposed test once, with the message the person approved", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = { signalProbe: { updateMany } } as never;
    expect(
      await claimProbeForSend(
        prisma,
        { spaceId: "ws", id: "pr-1", userId: "u1", message: "Oi" },
        NOW,
      ),
    ).toBe(true);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "pr-1", spaceId: "ws", status: "proposed" },
      data: expect.objectContaining({ status: "sent", message: "Oi", approvedByUserId: "u1" }),
    });
  });
});

describe("scoring a test", () => {
  const sentAt = new Date("2026-11-04T12:00:00.000Z");
  const firstReplyAt = new Date("2026-11-04T12:42:00.000Z");
  const row = {
    id: "pr-1",
    spaceId: "ws",
    accountId: "acc-1",
    status: "replied",
    sentAt,
    firstReplyAt,
    replies: [
      { at: firstReplyAt.toISOString(), text: "Olá! Temos sim, posso te mandar a tabela?" },
      { at: "2026-11-04T13:00:00.000Z", text: "Conseguiu ver?" },
    ],
  };

  it("measures the first answer from the timestamps", () => {
    expect(probeMetrics(row as never)).toEqual({ firstReplyMinutes: 42, replies: 2 });
  });

  it("records the result as a lead-oculto signal with the exchange as evidence", async () => {
    const signalCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "sig-1",
      ...data,
    }));
    const probeUpdate = vi.fn(async () => ({}));
    const prisma = {
      signalProbe: { findFirst: vi.fn(async () => row), update: probeUpdate },
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: { findFirst: vi.fn(async () => null), create: signalCreate },
    } as never;
    const result = await scoreProbe(prisma, {
      spaceId: "ws",
      id: "pr-1",
      quality: 4,
      followedUp: true,
      summary: "Respondeu rápido e ofereceu a tabela.",
      createdByBotId: "bot-1",
    });
    expect(result).toEqual({
      ok: true,
      score: { firstReplyMinutes: 42, replies: 2, quality: 4, followedUp: true },
    });
    expect(signalCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        typeId: "lead-oculto",
        detector: "active-probe",
        dedupeKey: "probe:pr-1",
        snippet: "Olá! Temos sim, posso te mandar a tabela?",
        publishedAt: sentAt,
        confidence: 1,
      }),
    });
    expect(probeUpdate).toHaveBeenCalledWith({
      where: { id: "pr-1" },
      data: expect.objectContaining({ status: "scored", signalId: "sig-1" }),
    });
  });

  it("scores a test nobody answered without a quality", async () => {
    const prisma = {
      signalProbe: {
        findFirst: vi.fn(async () => ({ ...row, status: "sent", firstReplyAt: null, replies: [] })),
        update: vi.fn(async () => ({})),
      },
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "sig-2" })),
      },
    } as never;
    const result = await scoreProbe(prisma, {
      spaceId: "ws",
      id: "pr-1",
      quality: 5,
      followedUp: true,
      summary: "Sem resposta.",
    });
    expect(result).toEqual({
      ok: true,
      score: { firstReplyMinutes: null, replies: 0, quality: null, followedUp: false },
    });
  });
});

describe("a signal found again", () => {
  it("is the same signal, not a second one", async () => {
    const existing = { id: "sig-1", accountId: "acc-1", dedupeKey: "news:abc" };
    const create = vi.fn();
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: { findFirst: vi.fn(async () => existing), create },
    } as never;
    const result = await createSignal(
      prisma,
      "ws",
      { accountId: "acc-1", phrase: "Rodada série A", dedupeKey: "news:abc" },
      { createdByBotId: "bot-1" },
    );
    expect(result).toEqual({ ok: true, value: existing, duplicate: true });
    expect(create).not.toHaveBeenCalled();
  });
});
