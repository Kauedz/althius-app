import { describe, expect, it, vi } from "vitest";
import { updateSequence } from "./sequences.js";

const now = new Date("2026-11-09T12:00:00.000Z");

const stepRow = (order: number, over: Record<string, unknown> = {}) => ({
  id: `st-${order}`,
  spaceId: "ws",
  sequenceId: "seq-1",
  contactId: null,
  order,
  channel: "whatsapp",
  linkedinKind: "message",
  delayDays: order === 1 ? 0 : 2,
  title: `Step ${order}`,
  subject: null,
  body: "Oi",
  status: "pending",
  sentAt: null,
  scheduledAt: null,
  waitReason: null,
  waitDetail: null,
  ...over,
});

function sequenceRow(status: string, steps: ReturnType<typeof stepRow>[]) {
  return {
    id: "seq-1",
    spaceId: "ws",
    accountId: "acc-1",
    name: "Acme",
    status,
    pauseReason: null,
    endedBy: null,
    approvedByUserId: status === "proposed" ? null : "u1",
    approvedAt: status === "proposed" ? null : now,
    timezone: "America/Sao_Paulo",
    sendDays: [1, 2, 3, 4, 5],
    windowStart: "09:00",
    windowEnd: "17:00",
    dailyLimit: 3,
    intervalMinutes: 30,
    sendOnHolidays: false,
    createdByBotId: null,
    createdByUserId: null,
    createdAt: now,
    updatedAt: now,
    steps,
    account: { name: "Acme", domain: null, archivedAt: null },
    createdByBot: null,
    createdByUser: null,
  };
}

function setup(row: ReturnType<typeof sequenceRow>) {
  const update = vi.fn(async (_args: unknown) => ({}));
  const prisma = {
    targetSequence: { findFirst: vi.fn(async () => row), update },
    targetContact: { findMany: vi.fn(async () => []) },
  } as never;
  return { prisma, update };
}

const edit = (steps: number) => ({
  id: "seq-1",
  steps: Array.from({ length: steps }, (_, index) => ({
    channel: "whatsapp" as const,
    title: `New ${index + 1}`,
    body: `Texto ${index + 1}`,
    delayDays: index === 0 ? 0 : 3,
  })),
});

describe("editing a sequence that is running", () => {
  const running = () =>
    sequenceRow("active", [stepRow(1, { status: "sent", sentAt: now }), stepRow(2), stepRow(3)]);

  it("changes the pending steps where they are and never touches one that was sent", async () => {
    const { prisma, update } = setup(running());
    const result = await updateSequence(prisma, "ws", edit(4));
    expect(result.ok).toBe(true);
    const data = (update.mock.calls[0]![0] as { data: { steps: Record<string, unknown> } }).data
      .steps;
    expect(data.deleteMany).toEqual({ status: "pending", order: { gt: 4 } });
    // Only pending rows are rewritten, so a step sent a moment ago, while this was being saved, is left alone.
    expect(data.updateMany).toEqual([
      {
        where: { order: 1, status: "pending" },
        data: expect.objectContaining({ body: "Texto 1" }),
      },
      {
        where: { order: 2, status: "pending" },
        data: expect.objectContaining({ body: "Texto 2" }),
      },
      {
        where: { order: 3, status: "pending" },
        data: expect.objectContaining({ body: "Texto 3" }),
      },
    ]);
    expect(data.create).toEqual([expect.objectContaining({ order: 4, body: "Texto 4" })]);
  });

  it("clears the planned time of a step whose text changed, so the agenda plans it again", async () => {
    const { prisma, update } = setup(running());
    await updateSequence(prisma, "ws", edit(3));
    const steps = (
      update.mock.calls[0]![0] as { data: { steps: { updateMany: { data: unknown }[] } } }
    ).data.steps;
    expect(steps.updateMany[1]!.data).toMatchObject({
      scheduledAt: null,
      waitReason: null,
      waitDetail: null,
    });
  });

  it("drops only pending steps when the sequence gets shorter", async () => {
    const { prisma, update } = setup(running());
    await updateSequence(prisma, "ws", edit(2));
    const steps = (update.mock.calls[0]![0] as { data: { steps: { deleteMany: unknown } } }).data
      .steps;
    expect(steps.deleteMany).toEqual({ status: "pending", order: { gt: 2 } });
  });

  it("refuses to remove a step that was already sent", async () => {
    const sent = sequenceRow("active", [
      stepRow(1, { status: "sent", sentAt: now }),
      stepRow(2, { status: "sent", sentAt: now }),
      stepRow(3),
    ]);
    const { prisma, update } = setup(sent);
    expect(await updateSequence(prisma, "ws", edit(1))).toEqual({
      ok: false,
      error: "Cannot remove steps that have already been sent.",
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("editing a proposed sequence", () => {
  it("still replaces all the steps, since nothing was sent", async () => {
    const { prisma, update } = setup(sequenceRow("proposed", [stepRow(1), stepRow(2)]));
    await updateSequence(prisma, "ws", edit(3));
    const steps = (update.mock.calls[0]![0] as { data: { steps: Record<string, unknown> } }).data
      .steps;
    expect(steps.deleteMany).toEqual({});
    expect(steps.create).toHaveLength(3);
    expect(steps.updateMany).toBeUndefined();
  });
});
