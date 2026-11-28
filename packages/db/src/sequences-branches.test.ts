import { describe, expect, it, vi } from "vitest";
import {
  answerSequence,
  markStepSent,
  outcomesOf,
  resumeSequence,
  toSequenceDto,
  updateSequence,
} from "./sequences.js";

const now = new Date("2026-11-09T12:00:00.000Z");

const stepRow = (order: number, over: Record<string, unknown> = {}) => ({
  id: `st-${order}`,
  spaceId: "ws",
  sequenceId: "seq-1",
  contactId: null,
  order,
  channel: "linkedin",
  linkedinKind: "message",
  delayDays: order === 1 ? 0 : 2,
  condition: null,
  branch: null,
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

const tree = () => [
  stepRow(1, { linkedinKind: "connection", status: "sent", sentAt: now }),
  stepRow(2, { condition: "connection_accepted", branch: "yes" }),
  stepRow(3, { channel: "email", subject: "Oi", condition: "connection_accepted", branch: "no" }),
];

function sequenceRow(
  status: string,
  steps: ReturnType<typeof stepRow>[],
  outcomes: unknown = {},
  pauseReason: string | null = null,
) {
  return {
    id: "seq-1",
    spaceId: "ws",
    accountId: "acc-1",
    name: "Acme",
    status,
    pauseReason,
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
    outcomes,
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

function setup(row: ReturnType<typeof sequenceRow>, pendingLeft = 1) {
  const sequenceUpdate = vi.fn(async (_args: unknown) => ({ count: 1 }));
  const stepUpdate = vi.fn(async (_args: unknown) => ({ count: 1 }));
  const prisma = {
    targetSequence: { findFirst: vi.fn(async () => row), updateMany: sequenceUpdate },
    targetSequenceStep: { updateMany: stepUpdate, count: vi.fn(async () => pendingLeft) },
  } as never;
  return { prisma, sequenceUpdate, stepUpdate };
}

describe("answering a question of the tree", () => {
  it("records the answer and leaves out the pending steps of the other one", async () => {
    const { prisma, sequenceUpdate, stepUpdate } = setup(sequenceRow("active", tree()));

    const result = await answerSequence(prisma, "ws", {
      id: "seq-1",
      condition: "connection_accepted",
      outcome: "yes",
    });

    expect(result.ok).toBe(true);
    expect(sequenceUpdate).toHaveBeenCalledWith({
      where: { id: "seq-1", spaceId: "ws" },
      data: { outcomes: { connection_accepted: "yes" } },
    });
    expect(stepUpdate).toHaveBeenCalledWith({
      where: {
        sequenceId: "seq-1",
        spaceId: "ws",
        status: "pending",
        condition: "connection_accepted",
        branch: { not: "yes" },
      },
      data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
    });
  });

  it("keeps the answers already given", async () => {
    const row = sequenceRow("active", tree(), { replied: "no" });
    const { prisma, sequenceUpdate } = setup(row);
    await answerSequence(prisma, "ws", {
      id: "seq-1",
      condition: "connection_accepted",
      outcome: "no",
    });
    expect(sequenceUpdate.mock.calls[0]?.[0]).toMatchObject({
      data: { outcomes: { replied: "no", connection_accepted: "no" } },
    });
  });

  it("ends the sequence when nothing is left to send after the answer", async () => {
    const { prisma, sequenceUpdate } = setup(sequenceRow("active", tree()), 0);
    await answerSequence(prisma, "ws", {
      id: "seq-1",
      condition: "connection_accepted",
      outcome: "yes",
    });
    expect(sequenceUpdate).toHaveBeenLastCalledWith({
      where: { id: "seq-1", spaceId: "ws", status: { in: ["proposed", "active", "paused"] } },
      data: { status: "ended", endedBy: "completed" },
    });
  });

  it("refuses a question the sequence does not ask, and one that was not approved yet", async () => {
    const asked = setup(sequenceRow("active", tree()));
    expect(
      await answerSequence(asked.prisma, "ws", {
        id: "seq-1",
        condition: "opened",
        outcome: "yes",
      }),
    ).toEqual({ ok: false, error: "This sequence does not ask that question." });

    const proposed = setup(sequenceRow("proposed", tree()));
    expect(
      (
        await answerSequence(proposed.prisma, "ws", {
          id: "seq-1",
          condition: "connection_accepted",
          outcome: "yes",
        })
      ).ok,
    ).toBe(false);
    expect(proposed.stepUpdate).not.toHaveBeenCalled();
  });
});

describe("the tree in the sequence the screen reads", () => {
  it("carries each step's question and answer, and what was answered so far", () => {
    const dto = toSequenceDto(
      sequenceRow("active", tree(), { connection_accepted: "yes" }) as never,
    );
    expect(dto.steps.map((step) => [step.condition, step.branch])).toEqual([
      [null, null],
      ["connection_accepted", "yes"],
      ["connection_accepted", "no"],
    ]);
    expect(dto.outcomes).toEqual({ connection_accepted: "yes" });
  });

  it("ignores anything stored as an answer that is not one", () => {
    expect(outcomesOf({ connection_accepted: "maybe" })).toEqual({});
    expect(outcomesOf(null)).toEqual({});
    expect(outcomesOf({ opened: "no" })).toEqual({ opened: "no" });
  });

  it("keeps condition and branch when editing a sequence", async () => {
    const update = vi.fn(async (_args: unknown) => ({}));
    const row = sequenceRow("proposed", tree());
    const prisma = {
      targetSequence: { findFirst: vi.fn(async () => row), update },
      targetContact: { findMany: vi.fn(async () => []) },
    } as never;

    const result = await updateSequence(prisma, "ws", {
      id: "seq-1",
      steps: [
        {
          channel: "linkedin",
          linkedinKind: "connection_note",
          title: "Invite",
          body: "Oi",
          delayDays: 0,
        },
        {
          channel: "linkedin",
          linkedinKind: "message",
          title: "Msg",
          body: "Valeu!",
          delayDays: 1,
          condition: "connection_accepted",
          branch: "yes",
        },
        {
          channel: "email",
          title: "Fallback",
          subject: "Oi",
          body: "Por e-mail",
          delayDays: 4,
          condition: "connection_accepted",
          branch: "no",
        },
      ],
    });

    expect(result.ok).toBe(true);
    const created = (
      update.mock.calls[0]?.[0] as { data: { steps: { create: unknown[] } } } | undefined
    )?.data.steps.create;
    expect(created).toEqual([
      expect.objectContaining({ order: 1, condition: null, branch: null }),
      expect.objectContaining({ order: 2, condition: "connection_accepted", branch: "yes" }),
      expect.objectContaining({ order: 3, condition: "connection_accepted", branch: "no" }),
    ]);
  });

  it("refuses to mark a gated step as sent before its question is answered", async () => {
    const stepUpdate = vi.fn(async () => ({ count: 1 }));
    const unanswered = sequenceRow("active", [
      stepRow(1, { linkedinKind: "connection", status: "sent", sentAt: now }),
      stepRow(2, { condition: "connection_accepted", branch: "yes" }),
    ]);
    const prisma = {
      targetSequence: { findFirst: vi.fn(async () => unanswered), updateMany: vi.fn() },
      targetSequenceStep: { updateMany: stepUpdate },
    } as never;

    expect(await markStepSent(prisma, "ws", "seq-1", "st-2", now)).toEqual({
      ok: false,
      error: "Answer the sequence question before marking this step as sent.",
    });
    expect(stepUpdate).not.toHaveBeenCalled();
  });
});

describe("resuming a sequence that paused because the contact interacted", () => {
  const repliedTree = () => [
    stepRow(1, { status: "sent", sentAt: now }),
    stepRow(2, { condition: "replied", branch: "yes" }),
    stepRow(3, { condition: "replied", branch: "no" }),
  ];

  it("goes on by the Yes path and leaves the No steps out", async () => {
    const row = sequenceRow("paused", repliedTree(), {}, "replied");
    const { prisma, sequenceUpdate, stepUpdate } = setup(row);
    const result = await resumeSequence(prisma, "ws", "seq-1");
    expect(result.ok).toBe(true);
    expect(sequenceUpdate).toHaveBeenCalledWith({
      where: { id: "seq-1", spaceId: "ws" },
      data: { outcomes: { replied: "yes" } },
    });
    expect(stepUpdate).toHaveBeenCalledWith({
      where: {
        sequenceId: "seq-1",
        spaceId: "ws",
        status: "pending",
        condition: "replied",
        branch: "no",
      },
      data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
    });
  });

  it("does not answer anything for a sequence paused by hand", async () => {
    const row = sequenceRow("paused", repliedTree(), {}, "manual");
    const { prisma, stepUpdate } = setup(row);
    await resumeSequence(prisma, "ws", "seq-1");
    expect(stepUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "skipped" }) }),
    );
  });
});
