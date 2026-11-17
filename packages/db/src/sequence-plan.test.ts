import { describe, expect, it, vi } from "vitest";
import { previewApproval, replanSender } from "./sequence-plan.js";

const NOW = new Date("2026-11-09T13:00:00.000Z"); // Monday 10:00 in São Paulo
const SPACE = "ws";
const USER = "u1";

type FakeStep = {
  id: string;
  order: number;
  channel: string;
  linkedinKind: string;
  delayDays: number;
  subject: string | null;
  body: string;
  status: string;
  sentAt: Date | null;
  scheduledAt: Date | null;
  waitReason: string | null;
  waitDetail: string | null;
  condition?: string | null;
  branch?: string | null;
  contact: {
    id: string;
    name: string;
    role: string | null;
    email: string | null;
    phone: string | null;
    linkedinUrl: string | null;
  } | null;
};

const contact = {
  id: "c1",
  name: "Ana",
  role: null,
  email: "ana@acme.test",
  phone: "5511999990000",
  linkedinUrl: null,
};

function step(order: number, over: Partial<FakeStep> = {}): FakeStep {
  return {
    id: `s${order}`,
    order,
    channel: "whatsapp",
    linkedinKind: "message",
    delayDays: order === 1 ? 0 : 2,
    subject: null,
    body: "Oi",
    status: "pending",
    sentAt: null,
    scheduledAt: null,
    waitReason: null,
    waitDetail: null,
    contact,
    ...over,
  };
}

function sequence(id: string, steps: FakeStep[], over: Record<string, unknown> = {}) {
  return {
    id,
    spaceId: SPACE,
    status: "active",
    approvedByUserId: USER,
    approvedAt: new Date("2026-11-06T12:00:00.000Z"),
    approvedByUser: { name: "Kauê" },
    account: { id: "a1", name: "Acme", domain: "acme.test" },
    timezone: "America/Sao_Paulo",
    sendDays: [1, 2, 3, 4, 5],
    windowStart: "09:00",
    windowEnd: "17:00",
    dailyLimit: 3,
    intervalMinutes: 30,
    sendOnHolidays: false,
    steps,
    ...over,
  };
}

function setup(
  sequences: ReturnType<typeof sequence>[],
  sentHistory: Array<{ sentAt: Date; channel: string; linkedinKind: string }> = [],
) {
  const updateMany = vi.fn(async (_args: unknown) => ({ count: 1 }));
  const prisma = {
    targetSequence: { findMany: vi.fn(async () => sequences) },
    targetSequenceStep: {
      findMany: vi.fn(async () => sentHistory),
      updateMany,
    },
  };
  return { prisma: prisma as never, updateMany, sequences };
}

const run = (prisma: never, hasAccount = async () => true) =>
  replanSender(prisma, { spaceId: SPACE, userId: USER, now: NOW, hasAccount });

const stored = (updateMany: ReturnType<typeof vi.fn>) =>
  updateMany.mock.calls.map(
    (call) => call[0] as { where: { id?: string }; data: Record<string, unknown> },
  );

describe("replanSender", () => {
  it("writes the planned time of each pending step on the step", async () => {
    const { prisma, updateMany } = setup([sequence("a", [step(1), step(2)])]);
    await run(prisma);
    const writes = stored(updateMany).filter((write) => write.where.id);
    expect(writes.find((write) => write.where.id === "s1")?.data).toMatchObject({
      scheduledAt: NOW,
      waitReason: null,
    });
    expect(writes.find((write) => write.where.id === "s2")?.data.scheduledAt).toBeInstanceOf(Date);
  });

  it("writes nothing when the agenda has not changed", async () => {
    const first = setup([sequence("a", [step(1), step(2)])]);
    await run(first.prisma);
    // Feed back what was written.
    const planned = new Map(
      stored(first.updateMany)
        .filter((write) => write.where.id)
        .map((write) => [write.where.id as string, write.data]),
    );
    const again = setup([
      sequence(
        "a",
        [step(1), step(2)].map((item) => ({
          ...item,
          scheduledAt: (planned.get(item.id)?.scheduledAt as Date) ?? null,
          waitReason: (planned.get(item.id)?.waitReason as string) ?? null,
          waitDetail: (planned.get(item.id)?.waitDetail as string) ?? null,
        })),
      ),
    ]);
    await run(again.prisma);
    expect(stored(again.updateMany).filter((write) => write.where.id)).toEqual([]);
  });

  it("says why a step cannot go: no contact, nothing to reach them by, a missing variable, no account", async () => {
    const cases: [Partial<FakeStep>, string, boolean][] = [
      [{ contact: null }, "no_contact", true],
      [{ contact: { ...contact, phone: null } }, "unreachable", true],
      [{ body: "Oi {{empresa_inexistente}}" }, "missing_variable", true],
      [{}, "no_account", false],
    ];
    for (const [over, reason, hasAccount] of cases) {
      const { prisma, updateMany } = setup([sequence("a", [step(1, over)])]);
      await run(prisma, async () => hasAccount);
      const write = stored(updateMany).find((item) => item.where.id === "s1");
      expect(write?.data).toMatchObject({ scheduledAt: null, waitReason: reason });
    }
  });

  it("holds a step of the tree until its question is answered, and what comes after it", async () => {
    const steps = [
      step(1, { status: "sent", sentAt: new Date("2026-11-07T12:00:00.000Z") }),
      step(2, { condition: "connection_accepted", branch: "yes" }),
      step(3, { condition: "connection_accepted", branch: "no" }),
    ];
    const { prisma, updateMany } = setup([sequence("a", steps)]);
    await run(prisma);
    const writes = stored(updateMany).filter((write) => write.where.id);
    expect(writes.find((write) => write.where.id === "s2")?.data).toMatchObject({
      scheduledAt: null,
      waitReason: "awaiting_answer",
    });
    // Nothing is planned for what comes after it: it stays unscheduled, so there is nothing to write.
    expect(writes.find((write) => write.where.id === "s3")).toBeUndefined();
  });

  it("plans the step of the answer given, once the question was answered", async () => {
    const steps = [
      step(1, { status: "sent", sentAt: new Date("2026-11-07T12:00:00.000Z") }),
      step(2, { condition: "connection_accepted", branch: "yes" }),
      step(3, { condition: "connection_accepted", branch: "no", status: "skipped" }),
    ];
    const { prisma, updateMany } = setup([
      sequence("a", steps, { outcomes: { connection_accepted: "yes" } }),
    ]);
    await run(prisma);
    const write = stored(updateMany).find((item) => item.where.id === "s2");
    expect(write?.data.waitReason).not.toBe("awaiting_answer");
    expect(write?.data.scheduledAt).toBeInstanceOf(Date);
  });

  it("names the variable that is missing", async () => {
    const { prisma, updateMany } = setup([
      sequence("a", [step(1, { body: "Oi {{nome_da_pessoa_x}}" })]),
    ]);
    await run(prisma);
    const write = stored(updateMany).find((item) => item.where.id === "s1");
    expect(write?.data.waitReason).toBe("missing_variable");
    expect(write?.data.waitDetail).toBe("nome_da_pessoa_x");
  });

  it("counts what the sender already sent this week against the limits, across sequences", async () => {
    const history = Array.from({ length: 30 }, (_, index) => ({
      sentAt: new Date(Date.UTC(2026, 10, 9, 12, index)),
      channel: "whatsapp",
      linkedinKind: "message",
    }));
    const { prisma, updateMany } = setup([sequence("a", [step(1)])], history);
    const result = await run(prisma);
    const write = stored(updateMany).find((item) => item.where.id === "s1");
    expect(write?.data.waitReason).toBe("daily_limit");
    const writeData = write?.data as { scheduledAt: Date };
    expect(writeData.scheduledAt.toISOString()).toBe("2026-11-10T12:00:00.000Z");
    expect(result.limitHits).toContainEqual({
      category: "whatsapp",
      scope: "day",
      day: "2026-11-09",
    });
  });

  it("clears the times of steps whose sequence is paused or ended", async () => {
    const { prisma, updateMany } = setup([]);
    await run(prisma);
    const clear = stored(updateMany).find((item) => !item.where.id);
    expect(clear?.data).toEqual({ scheduledAt: null, waitReason: null, waitDetail: null });
    expect(clear?.where).toMatchObject({
      status: "pending",
      sequence: { approvedByUserId: USER, spaceId: SPACE, status: { in: ["paused", "ended"] } },
    });
  });

  it("keeps persisted send_failed and whatsapp_unavailable blockers without rescheduling into a loop", async () => {
    const { prisma, updateMany } = setup([
      sequence("a", [step(1, { waitReason: "send_failed", waitDetail: "rate_limited" })]),
      sequence("b", [
        { ...step(1, { id: "b1" }), waitReason: "unreachable", waitDetail: "whatsapp_unavailable" },
      ]),
    ]);
    await run(prisma);
    const writes = stored(updateMany);
    // Neither step already matching waitReason/waitDetail & scheduledAt: null is rescheduled.
    expect(writes.find((item) => item.where.id === "s1")).toBeUndefined();
    expect(writes.find((item) => item.where.id === "b1")).toBeUndefined();
  });
});

describe("previewApproval", () => {
  it("sem outras sequências devolve startAt igual a now", async () => {
    const proposedSeq = sequence("cand", [step(1)], {
      status: "proposed",
      approvedAt: null,
    });
    const prisma = {
      targetSequence: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; status: string } }) => {
          if (where.id === "cand" && where.status === "proposed") return proposedSeq;
          return null;
        }),
        findMany: vi.fn(async () => []),
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => []),
      },
    };

    const result = await previewApproval(prisma as never, {
      spaceId: SPACE,
      userId: USER,
      sequenceId: "cand",
      now: NOW,
    });

    expect(result).not.toBeNull();
    expect(result!.startAt).toEqual(NOW);
    expect(result!.projection.pushed).toEqual([]);
    expect(result!.others).toEqual([]);
  });

  it("com uma sequência ativa cheia no dia devolve startAt depois de now", async () => {
    const proposedSeq = sequence("cand", [step(1)], {
      status: "proposed",
      approvedAt: null,
    });
    // Active sequence seqOld approved earlier
    const seqOld = sequence("seqOld", [step(1)], {
      approvedAt: new Date(NOW.getTime() - 1000),
      status: "active",
    });

    // 29 sends in history on NOW's day (so with seqOld's step 1, daily limit of 30 is reached)
    const history = Array.from({ length: 29 }, (_, i) => ({
      sentAt: new Date(NOW.getTime() - i * 60_000),
      channel: "whatsapp",
      linkedinKind: "message",
    }));

    const prisma = {
      targetSequence: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; status: string } }) => {
          if (where.id === "cand" && where.status === "proposed") return proposedSeq;
          return null;
        }),
        findMany: vi.fn(async () => [seqOld]),
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => history),
      },
    };

    const result = await previewApproval(prisma as never, {
      spaceId: SPACE,
      userId: USER,
      sequenceId: "cand",
      now: NOW,
    });

    expect(result).not.toBeNull();
    expect(result!.startAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(result!.others).toHaveLength(1);
    expect(result!.others[0]).toMatchObject({ id: "seqOld", accountName: "Acme" });
  });

  it("sequência que não é proposed devolve null", async () => {
    const prisma = {
      targetSequence: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => []),
      },
    };

    const result = await previewApproval(prisma as never, {
      spaceId: SPACE,
      userId: USER,
      sequenceId: "already-active",
      now: NOW,
    });

    expect(result).toBeNull();
  });
});
