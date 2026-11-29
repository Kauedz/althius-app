import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@althius.test",
  isDeploymentOwner: false,
};

const now = new Date("2026-10-31T12:00:00.000Z");

const stepRow = (order: number, overrides: Record<string, unknown> = {}) => ({
  id: `st-${order}`,
  spaceId: "space-1",
  sequenceId: "seq-1",
  contactId: null,
  order,
  channel: "email",
  linkedinKind: "message",
  delayDays: 0,
  title: `Step ${order}`,
  subject: "Hello",
  body: "Hi there",
  status: "pending",
  sentAt: null,
  scheduledAt: null,
  waitReason: null,
  waitDetail: null,
  ...overrides,
});

const sequenceRow = (overrides: Record<string, unknown> = {}) => ({
  id: "seq-1",
  spaceId: "space-1",
  accountId: "acc-1",
  name: "Acme outreach",
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedByUserId: null,
  approvedAt: null,
  timezone: "America/Sao_Paulo",
  sendDays: [1, 2, 3, 4, 5],
  windowStart: "09:00",
  windowEnd: "17:00",
  dailyLimit: 3,
  intervalMinutes: 30,
  sendOnHolidays: false,
  createdByBotId: "bot-1",
  createdByUserId: "user-1",
  createdAt: now,
  updatedAt: now,
  steps: [stepRow(1), stepRow(2, { delayDays: 3 })],
  account: { name: "Acme", domain: "acme.example", archivedAt: null },
  createdByBot: { name: "Chief" },
  createdByUser: null,
  ...overrides,
});

function setup(given: Record<string, unknown>) {
  // A change to a live sequence plans the sender's agenda again, which reads these.
  const prisma = {
    ...given,
    targetSequence: { findMany: vi.fn(async () => []), ...(given.targetSequence as object) },
    targetSequenceStep: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
      ...(given.targetSequenceStep as object),
    },
  };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client };
}

// An account with someone to reach: a sequence needs one.
const reachableContacts = {
  findMany: vi.fn(async () => [
    {
      id: "c-1",
      email: "ana@acme.example",
      phone: null,
      linkedinUrl: null,
      whatsappStatus: null,
      handles: [],
    },
  ]),
};

const input = {
  accountId: "acc-1",
  name: "Acme outreach",
  steps: [
    { channel: "email" as const, title: "Intro", subject: "Hello", body: "Hi there" },
    { channel: "linkedin" as const, title: "Nudge", body: "Saw your post", delayDays: 3 },
  ],
};

describe("sequences API", () => {
  it("creates a proposed sequence with its steps in order", async () => {
    const create = vi.fn(async () => sequenceRow());
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: reachableContacts,
      targetSequence: { findFirst: vi.fn(async () => null), create },
    });
    const sequence = await client.sequences.create(input);
    expect(sequence).toMatchObject({
      id: "seq-1",
      status: "proposed",
      accountName: "Acme",
      accountDomain: "acme.example",
    });
    expect(sequence.steps.map((step) => step.order)).toEqual([1, 2]);
    const args = create.mock.calls[0] as unknown as [
      { data: { status: string; steps: { create: { order: number; delayDays: number }[] } } },
    ];
    expect(args[0].data.status).toBe("proposed");
    expect(args[0].data.steps.create.map((step) => [step.order, step.delayDays])).toEqual([
      [1, 0],
      [2, 3],
    ]);
  });

  it("lets an account have a second sequence while the first is live", async () => {
    const create = vi.fn(async () => sequenceRow({ id: "seq-2" }));
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: reachableContacts,
      targetSequence: { findFirst: vi.fn(async () => ({ id: "seq-0" })), create },
    });
    await expect(client.sequences.create(input)).resolves.toMatchObject({ id: "seq-2" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("refuses an archived account, a missing account and a contact of another account", async () => {
    const create = vi.fn();
    const archived = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: now })) },
      targetSequence: { create },
    });
    await expect(archived.client.sequences.create(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const missing = setup({
      targetAccount: { findFirst: vi.fn(async () => null) },
      targetSequence: { create },
    });
    await expect(missing.client.sequences.create(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const foreign = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: { findMany: vi.fn(async () => []) },
      targetSequence: { findFirst: vi.fn(async () => null), create },
    });
    await expect(
      foreign.client.sequences.create({
        ...input,
        steps: [{ ...input.steps[0]!, contactId: "c-foreign" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a sequence without steps and an e-mail step without a subject", async () => {
    const { client } = setup({});
    await expect(client.sequences.create({ ...input, steps: [] })).rejects.toBeDefined();
    await expect(
      client.sequences.create({
        ...input,
        steps: [{ channel: "email", title: "Intro", body: "Hi there" }],
      }),
    ).rejects.toBeDefined();
  });

  it("edits the name and replaces the steps of a proposed sequence", async () => {
    const update = vi.fn(async () => ({}));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(sequenceRow())
      .mockResolvedValue(sequenceRow({ name: "Renamed" }));
    const { client } = setup({
      targetSequence: { findFirst, update },
      targetContact: { findMany: vi.fn(async () => [{ id: "c-1" }]) },
    });
    const sequence = await client.sequences.update({
      id: "seq-1",
      name: "Renamed",
      steps: [
        { channel: "email", title: "Intro", subject: "Hello", body: "New body", contactId: "c-1" },
      ],
    });
    expect(sequence.name).toBe("Renamed");
    const args = update.mock.calls[0] as unknown as [
      { where: unknown; data: { name: string; steps: { deleteMany: unknown; create: unknown[] } } },
    ];
    expect(args[0].where).toEqual({
      id: "seq-1",
      spaceId: "space-1",
      status: { in: ["proposed", "active", "paused"] },
    });
    expect(args[0].data.name).toBe("Renamed");
    expect(args[0].data.steps.deleteMany).toEqual({});
    expect(args[0].data.steps.create).toEqual([
      expect.objectContaining({ order: 1, contactId: "c-1", body: "New body", delayDays: 0 }),
    ]);
  });

  describe("deleting", () => {
    it("removes an ended sequence", async () => {
      const deleteMany = vi.fn(async () => ({ count: 1 }));
      const { client } = setup({ targetSequence: { deleteMany } });
      await expect(client.sequences.delete({ id: "seq-1" })).resolves.toEqual({ ok: true });
      const args = deleteMany.mock.calls[0] as unknown as [{ where: unknown }];
      expect(args[0].where).toEqual({ id: "seq-1", spaceId: "space-1", status: "ended" });
    });

    it("refuses a sequence that has not ended, or that is not there", async () => {
      const { client } = setup({
        targetSequence: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      });
      await expect(client.sequences.delete({ id: "seq-1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });
  });

  describe("sending a step by hand", () => {
    const running = (steps: ReturnType<typeof stepRow>[], status = "active") =>
      sequenceRow({ status, approvedAt: now, approvedByUserId: "user-1", steps });

    it("records the next step as sent and keeps the sequence going while steps remain", async () => {
      const stepUpdate = vi.fn(async () => ({ count: 1 }));
      const sequenceUpdate = vi.fn(async () => ({ count: 1 }));
      const findFirst = vi.fn(async () => running([stepRow(1), stepRow(2)]));
      const { client } = setup({
        targetSequence: { findFirst, updateMany: sequenceUpdate },
        targetSequenceStep: { updateMany: stepUpdate },
      });
      await client.sequences.markStepSent({ id: "seq-1", stepId: "st-1" });
      const args = stepUpdate.mock.calls[0] as unknown as [
        { where: unknown; data: { status: string } },
      ];
      expect(args[0].where).toEqual({
        id: "st-1",
        sequenceId: "seq-1",
        spaceId: "space-1",
        status: "pending",
      });
      expect(args[0].data.status).toBe("sent");
      expect(sequenceUpdate).not.toHaveBeenCalled();
    });

    it("ends the sequence as completed when the last step is the one sent", async () => {
      const sequenceUpdate = vi.fn(async () => ({ count: 1 }));
      const { client } = setup({
        targetSequence: {
          findFirst: vi.fn(async () => running([stepRow(1, { status: "sent" }), stepRow(2)])),
          updateMany: sequenceUpdate,
        },
        targetSequenceStep: { updateMany: vi.fn(async () => ({ count: 1 })) },
      });
      await client.sequences.markStepSent({ id: "seq-1", stepId: "st-2" });
      const args = sequenceUpdate.mock.calls[0] as unknown as [{ data: unknown }];
      expect(args[0].data).toEqual({ status: "ended", endedBy: "completed" });
    });

    it("refuses a step that is not the next one", async () => {
      const stepUpdate = vi.fn(async () => ({ count: 1 }));
      const { client } = setup({
        targetSequence: { findFirst: vi.fn(async () => running([stepRow(1), stepRow(2)])) },
        targetSequenceStep: { updateMany: stepUpdate },
      });
      await expect(
        client.sequences.markStepSent({ id: "seq-1", stepId: "st-2" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(stepUpdate).not.toHaveBeenCalled();
    });

    it("refuses a sequence that is not running", async () => {
      const stepUpdate = vi.fn(async () => ({ count: 1 }));
      for (const status of ["proposed", "ended"]) {
        const { client } = setup({
          targetSequence: { findFirst: vi.fn(async () => running([stepRow(1)], status)) },
          targetSequenceStep: { updateMany: stepUpdate },
        });
        await expect(
          client.sequences.markStepSent({ id: "seq-1", stepId: "st-1" }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      expect(stepUpdate).not.toHaveBeenCalled();
    });

    it("refuses a step the automatic sender took first", async () => {
      const { client } = setup({
        targetSequence: { findFirst: vi.fn(async () => running([stepRow(1)])) },
        targetSequenceStep: { updateMany: vi.fn(async () => ({ count: 0 })) },
      });
      await expect(
        client.sequences.markStepSent({ id: "seq-1", stepId: "st-1" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  describe("the schedule", () => {
    const schedule = {
      timezone: "America/Sao_Paulo",
      days: [1, 3, 5],
      windowStart: "08:00",
      windowEnd: "12:00",
      dailyLimit: 5,
      intervalMinutes: 15,
    };

    it("is part of what a sequence shows", async () => {
      const { client } = setup({
        targetSequence: {
          findMany: vi.fn(async () => [sequenceRow({ windowStart: "08:00", dailyLimit: 7 })]),
        },
      });
      const [sequence] = await client.sequences.list({});
      expect(sequence?.schedule).toEqual({
        timezone: "America/Sao_Paulo",
        days: [1, 2, 3, 4, 5],
        windowStart: "08:00",
        windowEnd: "17:00",
        dailyLimit: 7,
        intervalMinutes: 30,
        sendOnHolidays: false,
      });
    });

    it("changes on a live sequence without touching its steps", async () => {
      const update = vi.fn(async () => ({}));
      const findFirst = vi
        .fn()
        .mockResolvedValueOnce(sequenceRow({ status: "active" }))
        .mockResolvedValue(sequenceRow({ status: "active", windowEnd: "12:00" }));
      const { client } = setup({ targetSequence: { findFirst, update } });
      await client.sequences.update({ id: "seq-1", schedule });
      const args = update.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
      expect(args[0].where).toEqual({
        id: "seq-1",
        spaceId: "space-1",
        status: { in: ["proposed", "active", "paused"] },
      });
      expect(args[0].data).toEqual({
        timezone: "America/Sao_Paulo",
        sendDays: [1, 3, 5],
        windowStart: "08:00",
        windowEnd: "12:00",
        dailyLimit: 5,
        intervalMinutes: 15,
        sendOnHolidays: false,
      });
    });

    it("is refused on an ended sequence, and an invalid one is refused before anything is read", async () => {
      const update = vi.fn();
      const ended = setup({
        targetSequence: { findFirst: vi.fn(async () => sequenceRow({ status: "ended" })), update },
      });
      await expect(ended.client.sequences.update({ id: "seq-1", schedule })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      const findFirst = vi.fn();
      const invalid = setup({ targetSequence: { findFirst, update } });
      await expect(
        invalid.client.sequences.update({
          id: "seq-1",
          schedule: { ...schedule, windowStart: "18:00" },
        }),
      ).rejects.toBeDefined();
      expect(findFirst).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });
  });

  it("refuses to edit a sequence that ended, of an archived account or with a foreign contact", async () => {
    const update = vi.fn();
    const ended = setup({
      targetSequence: { findFirst: vi.fn(async () => sequenceRow({ status: "ended" })), update },
    });
    await expect(ended.client.sequences.update({ id: "seq-1", name: "x" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const archived = setup({
      targetSequence: {
        findFirst: vi.fn(async () =>
          sequenceRow({ account: { name: "Acme", domain: null, archivedAt: now } }),
        ),
        update,
      },
    });
    await expect(
      archived.client.sequences.update({ id: "seq-1", name: "x" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const foreign = setup({
      targetSequence: { findFirst: vi.fn(async () => sequenceRow()), update },
      targetContact: { findMany: vi.fn(async () => []) },
    });
    await expect(
      foreign.client.sequences.update({
        id: "seq-1",
        steps: [{ channel: "linkedin", title: "Hi", body: "Hi", contactId: "c-foreign" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(update).not.toHaveBeenCalled();
  });

  it("approves a proposed sequence of a live account", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(sequenceRow())
      .mockResolvedValue(
        sequenceRow({ status: "active", approvedByUserId: "user-1", approvedAt: now }),
      );
    const { client } = setup({ targetSequence: { findFirst, updateMany } });
    const sequence = await client.sequences.approve({ id: "seq-1" });
    expect(sequence.status).toBe("active");
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(args[0].where).toEqual({ id: "seq-1", spaceId: "space-1", status: "proposed" });
    expect(args[0].data).toMatchObject({ status: "active", approvedByUserId: "user-1" });
  });

  it("refuses to approve a sequence that is not proposed, or whose account is archived", async () => {
    const notProposed = setup({
      targetSequence: {
        findFirst: vi.fn(async () => sequenceRow({ status: "active" })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
    });
    await expect(notProposed.client.sequences.approve({ id: "seq-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const updateMany = vi.fn();
    const archived = setup({
      targetSequence: {
        findFirst: vi.fn(async () =>
          sequenceRow({ account: { name: "Acme", domain: null, archivedAt: now } }),
        ),
        updateMany,
      },
    });
    await expect(archived.client.sequences.approve({ id: "seq-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("pauses an active sequence, resumes a paused one and ends a live one", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => sequenceRow({ status: "paused" }));
    const { client } = setup({ targetSequence: { findFirst, updateMany } });
    await client.sequences.pause({ id: "seq-1" });
    await client.sequences.resume({ id: "seq-1" });
    await client.sequences.end({ id: "seq-1" });
    const calls = updateMany.mock.calls as unknown as [
      { where: Record<string, unknown>; data: Record<string, unknown> },
    ][];
    expect(calls[0]?.[0].where).toMatchObject({ status: "active" });
    expect(calls[0]?.[0].data).toMatchObject({ status: "paused", pauseReason: "manual" });
    expect(calls[1]?.[0].where).toMatchObject({ status: "paused" });
    expect(calls[1]?.[0].data).toMatchObject({ status: "active", pauseReason: null });
    expect(calls[2]?.[0].where).toMatchObject({ status: { in: ["proposed", "active", "paused"] } });
    expect(calls[2]?.[0].data).toMatchObject({ status: "ended", endedBy: "manual" });
  });

  it("rejects a proposal as ended by rejection", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client } = setup({
      targetSequence: {
        findFirst: vi.fn(async () => sequenceRow({ status: "ended", endedBy: "rejected" })),
        updateMany,
      },
    });
    const sequence = await client.sequences.reject({ id: "seq-1" });
    expect(sequence).toMatchObject({ status: "ended", endedBy: "rejected" });
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown }];
    expect(args[0].where).toEqual({ id: "seq-1", spaceId: "space-1", status: "proposed" });
  });

  it("shows the next step of an active sequence and none for the others", async () => {
    const approvedAt = new Date("2026-10-30T12:00:00.000Z");
    const findMany = vi.fn(async () => [
      sequenceRow({ id: "seq-a", status: "active", approvedAt }),
      sequenceRow({ id: "seq-p", status: "proposed" }),
    ]);
    const { client } = setup({ targetSequence: { findMany } });
    const rows = await client.sequences.list({});
    expect(rows.find((row) => row.id === "seq-a")?.nextStep).toEqual({
      order: 1,
      dueAt: approvedAt.toISOString(),
    });
    expect(rows.find((row) => row.id === "seq-p")?.nextStep).toBeNull();
  });

  it("lists the sequences of the space, filtered by status or account", async () => {
    const findMany = vi.fn(async () => [sequenceRow()]);
    const { client } = setup({ targetSequence: { findMany } });
    const rows = await client.sequences.list({ status: "proposed" });
    expect(rows.map((row) => row.id)).toEqual(["seq-1"]);
    await client.sequences.list({ accountId: "acc-1" });
    const calls = findMany.mock.calls as unknown as [{ where: Record<string, unknown> }][];
    expect(calls[0]?.[0].where).toEqual({ spaceId: "space-1", status: "proposed" });
    expect(calls[1]?.[0].where).toEqual({ spaceId: "space-1", accountId: "acc-1" });
  });

  it("refuses to create a sequence for an account assigned to another user", async () => {
    const { client } = setup({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          archivedAt: null,
          assignedUserId: "other-user",
          createdByUserId: "other-user",
        })),
      },
    });
    await expect(
      client.sequences.create({
        accountId: "acc-1",
        name: "Outreach",
        steps: [{ channel: "email", title: "Step 1", body: "Hi" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
