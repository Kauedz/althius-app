import { describe, expect, it, vi } from "vitest";
import type { SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps, SequenceSendRefused } from "./sequence-dispatch.js";

// 2026-11-09 is a Monday; São Paulo is UTC-3, so 12:00Z is 09:00.
const NOW = new Date("2026-11-09T13:00:00.000Z");

const contact = (overrides: Record<string, unknown> = {}) => ({
  id: "c-1",
  name: "Rita Souza",
  role: "Compras",
  email: "rita@acme.example",
  phone: "+5511999990000",
  linkedinUrl: "https://linkedin.example/in/rita",
  ...overrides,
});

const sequenceRow = (overrides: Record<string, unknown> = {}) => ({
  id: "seq-1",
  accountId: "acc-1",
  spaceId: "ws",
  status: "active",
  approvedByUserId: "user-1",
  timezone: "America/Sao_Paulo",
  sendDays: [1, 2, 3, 4, 5],
  windowStart: "09:00",
  windowEnd: "17:00",
  dailyLimit: 3,
  intervalMinutes: 30,
  sendOnHolidays: false,
  approvedByUser: { name: "Ana Lima" },
  account: { name: "Acme Cargas", segment: "Logística", domain: "acme.example" },
  ...overrides,
});

/** A step that has come due, with its sequence and contact, as the sender reads it. */
const step = (order: number, overrides: Record<string, unknown> = {}) => ({
  id: `st-${order}`,
  order,
  channel: "email",
  linkedinKind: "message",
  contactId: "c-1",
  contact: contact(),
  title: `Step ${order}`,
  subject: "Hello",
  body: "Hi there",
  status: "pending",
  scheduledAt: new Date("2026-11-09T12:00:00.000Z"),
  sequenceId: "seq-1",
  sequence: sequenceRow(),
  ...overrides,
});

function setup(
  due: ReturnType<typeof step>[],
  {
    claim = 1,
    left = 0,
    sender,
    owners = [{ spaceId: "ws", approvedByUserId: "user-1" }],
    limitHits = [],
  }: {
    claim?: number;
    left?: number;
    sender?: Partial<SequenceSender>;
    owners?: { spaceId: string; approvedByUserId: string | null }[];
    limitHits?: { category: string; scope: string; day: string }[];
  } = {},
) {
  const ownersQuery = vi.fn(async () => owners);
  const endSequence = vi.fn(async () => ({ count: 1 }));
  const claimStep = vi.fn(async () => ({ count: claim }));
  const dueQuery = vi.fn(async (_args: unknown) => due);
  const count = vi.fn(async () => left);
  const send = vi.fn(async () => {});
  const replan = vi.fn(async () => ({ limitHits })) as never;
  const prisma = {
    targetSequence: { findMany: ownersQuery, updateMany: endSequence },
    targetSequenceStep: { findMany: dueQuery, updateMany: claimStep, count },
  } as never;
  return {
    prisma,
    ownersQuery,
    dueQuery,
    claimStep,
    endSequence,
    count,
    send,
    replan,
    sender: { send, ...sender } as SequenceSender,
  };
}

const run = (
  t: ReturnType<typeof setup>,
  now: Date = NOW,
  hasAccount: () => Promise<boolean> = async () => true,
) => dispatchDueSteps({ prisma: t.prisma, sender: t.sender, now, hasAccount, replan: t.replan });

describe("dispatchDueSteps", () => {
  it("sends nothing without a sender and does not even look", async () => {
    const t = setup([step(1)]);
    expect(await dispatchDueSteps({ prisma: t.prisma, now: NOW })).toEqual({
      sent: 0,
      uncertain: 0,
      limitHits: [],
    });
    expect(t.ownersQuery).not.toHaveBeenCalled();
  });

  it("plans again for each person with an active sequence before it sends", async () => {
    const t = setup([], {
      owners: [
        { spaceId: "ws", approvedByUserId: "user-1" },
        { spaceId: "ws2", approvedByUserId: "user-2" },
        { spaceId: "ws", approvedByUserId: null },
      ],
    });
    const hasAccount = async () => true;
    await run(t, NOW, hasAccount);
    expect(t.replan).toHaveBeenCalledTimes(2);
    expect(t.replan).toHaveBeenCalledWith(t.prisma, {
      spaceId: "ws",
      userId: "user-1",
      now: NOW,
      hasAccount,
    });
  });

  it("hands on the limits that held sends back, with whose they are", async () => {
    const t = setup([], { limitHits: [{ category: "whatsapp", scope: "day", day: "2026-11-09" }] });
    const result = await run(t);
    expect(result.limitHits).toEqual([
      { category: "whatsapp", scope: "day", day: "2026-11-09", spaceId: "ws", userId: "user-1" },
    ]);
  });

  it("asks only for pending steps of active sequences whose agenda time has come", async () => {
    const t = setup([]);
    await run(t);
    const args = t.dueQuery.mock.calls[0]![0] as { where: unknown; orderBy: unknown };
    expect(args.where).toEqual({
      status: "pending",
      scheduledAt: { lte: NOW },
      sequence: {
        status: "active",
        approvedByUserId: { not: null },
        account: { archivedAt: null },
      },
    });
    expect(args.orderBy).toEqual({ scheduledAt: "asc" });
  });

  it("fills the variables of the subject and the body before sending", async () => {
    const t = setup([
      step(1, {
        subject: "{{empresa}} e nós",
        body: "Oi {{primeiro_nome}}, aqui é {{remetente.nome}}. Como vai a {{conta.nome}}?",
      }),
    ]);
    expect(await run(t)).toMatchObject({ sent: 1, uncertain: 0 });
    expect(t.send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Acme Cargas e nós",
        body: "Oi Rita, aqui é Ana Lima. Como vai a Acme Cargas?",
      }),
    );
  });

  it("holds a step whose variable has no value: nothing is taken or sent", async () => {
    const t = setup([
      step(1, {
        body: "Setor {{conta.segmento}}",
        sequence: sequenceRow({ account: { name: "Acme Cargas", segment: null, domain: null } }),
      }),
      step(2, { id: "st-2", subject: "Oi {{foo}}" }),
    ]);
    expect(await run(t)).toMatchObject({ sent: 0 });
    expect(t.claimStep).not.toHaveBeenCalled();
    expect(t.send).not.toHaveBeenCalled();
  });

  it("sends the due step once and marks it sent", async () => {
    const t = setup([step(1)], { left: 1 });
    expect(await run(t)).toMatchObject({ sent: 1, uncertain: 0 });
    expect(t.send).toHaveBeenCalledWith({
      channel: "email",
      spaceId: "ws",
      senderUserId: "user-1",
      accountId: "acc-1",
      contactId: "c-1",
      to: {
        name: "Rita Souza",
        email: "rita@acme.example",
        phone: "+5511999990000",
        linkedinUrl: "https://linkedin.example/in/rita",
      },
      subject: "Hello",
      body: "Hi there",
    });
    expect(t.claimStep).toHaveBeenCalledWith({
      where: { id: "st-1", status: "pending" },
      data: { status: "sent", sentAt: NOW },
    });
  });

  describe("the steps of a tree", () => {
    const gated = (branch: "yes" | "no", outcomes: Record<string, string>) =>
      step(2, { condition: "connection_accepted", branch, sequence: sequenceRow({ outcomes }) });

    it("holds a step that waits on a question nobody answered, even when its time has come", async () => {
      const t = setup([gated("yes", {})], { left: 1 });
      expect(await run(t)).toMatchObject({ sent: 0, uncertain: 0 });
      expect(t.claimStep).not.toHaveBeenCalled();
      expect(t.send).not.toHaveBeenCalled();
    });

    it("sends the step of the answer that was given and never the one of the other answer", async () => {
      const yes = setup([gated("yes", { connection_accepted: "yes" })], { left: 1 });
      expect(await run(yes)).toMatchObject({ sent: 1 });

      const other = setup([gated("no", { connection_accepted: "yes" })], { left: 1 });
      expect(await run(other)).toMatchObject({ sent: 0 });
      expect(other.send).not.toHaveBeenCalled();
    });

    it("still sends a step that asks nothing", async () => {
      const t = setup([step(1)], { left: 1 });
      expect(await run(t)).toMatchObject({ sent: 1 });
    });
  });

  describe("the checks made once more at the moment of sending", () => {
    it("never sends in the night, even when the agenda says a step is due", async () => {
      const t = setup([step(1)]);
      await run(t, new Date("2026-11-10T01:30:00.000Z")); // 22:30 in São Paulo
      await run(t, new Date("2026-11-09T08:00:00.000Z")); // 05:00
      expect(t.send).not.toHaveBeenCalled();
    });

    it("never sends outside the sequence's window or on a day it did not choose", async () => {
      const t = setup([step(1)]);
      await run(t, new Date("2026-11-09T20:00:00.000Z")); // 17:00, the window has closed
      await run(t, new Date("2026-11-14T15:00:00.000Z")); // Saturday
      expect(t.send).not.toHaveBeenCalled();
    });

    it("never sends a stored window that reaches into the night", async () => {
      const t = setup([
        step(1, { sequence: sequenceRow({ windowStart: "03:00", windowEnd: "23:30" }) }),
      ]);
      await run(t, new Date("2026-11-09T07:00:00.000Z")); // 04:00
      expect(t.send).not.toHaveBeenCalled();
    });

    it("holds a step on a holiday unless the sequence sends on holidays", async () => {
      const holiday = new Date("2026-11-20T15:00:00.000Z"); // Friday, Dia da Consciência Negra
      const held = setup([step(1)]);
      await run(held, holiday);
      expect(held.send).not.toHaveBeenCalled();
      const allowed = setup([step(1, { sequence: sequenceRow({ sendOnHolidays: true }) })]);
      await run(allowed, holiday);
      expect(allowed.send).toHaveBeenCalledTimes(1);
    });
  });

  it("dispatches LinkedIn connection requests with or without a note", async () => {
    const plain = setup([step(1, { channel: "linkedin", linkedinKind: "connection", body: "" })]);
    expect(await run(plain)).toMatchObject({ sent: 1 });
    expect(plain.send).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "linkedin", linkedinKind: "connection", body: "" }),
    );

    const noted = setup([
      step(1, {
        channel: "linkedin",
        linkedinKind: "connection_note",
        body: "Oi {{primeiro_nome}}!",
      }),
    ]);
    expect(await run(noted)).toMatchObject({ sent: 1 });
    expect(noted.send).toHaveBeenCalledWith(
      expect.objectContaining({ linkedinKind: "connection_note", body: "Oi Rita!" }),
    );
  });

  it("ends the sequence after its last step and keeps it going while a step is left", async () => {
    const last = setup([step(1)], { left: 0 });
    await run(last);
    expect(last.endSequence).toHaveBeenCalledWith({
      where: { id: "seq-1", status: "active" },
      data: { status: "ended", endedBy: "completed" },
    });
    const more = setup([step(1)], { left: 2 });
    await run(more);
    expect(more.endSequence).not.toHaveBeenCalled();
  });

  it("leaves a step alone when it has no contact or the contact lacks the address", async () => {
    const t = setup([
      step(1, { contactId: null, contact: null }),
      step(2, { id: "st-b", contact: contact({ email: null }) }),
      step(3, { id: "st-c", channel: "whatsapp", contact: contact({ phone: null }) }),
    ]);
    expect(await run(t)).toMatchObject({ sent: 0, uncertain: 0 });
    expect(t.send).not.toHaveBeenCalled();
    expect(t.claimStep).not.toHaveBeenCalled();
  });

  it("does not send a step another run already took", async () => {
    const t = setup([step(1)], { claim: 0 });
    expect(await run(t)).toMatchObject({ sent: 0 });
    expect(t.send).not.toHaveBeenCalled();
  });

  it("puts the step back when the sender refused for good, and carries on", async () => {
    const failing = {
      send: vi.fn().mockRejectedValueOnce(new SequenceSendRefused("no_sender_account")),
    };
    const t = setup([step(1), step(2, { id: "st-b", sequenceId: "seq-b" })], { sender: failing });
    failing.send.mockResolvedValueOnce(undefined);
    expect(await run(t)).toMatchObject({ sent: 1, uncertain: 0 });
    expect(t.claimStep).toHaveBeenCalledWith({
      where: { id: "st-1", status: "sent" },
      data: {
        status: "pending",
        sentAt: null,
        scheduledAt: null,
        waitReason: "no_account",
        waitDetail: null,
      },
    });
    expect(failing.send).toHaveBeenCalledTimes(2);
  });

  it.each([
    [true, "pauses for a person when the account replied or called since the last step"],
    [false, "follows the No path when nothing happened since the last step"],
  ] as const)("reads the account's history before the No path: %s (%s)", async (touched, _name) => {
    const stepUpdateMany = vi.fn(async () => ({ count: 1 }));
    const seqUpdateMany = vi.fn(async () => ({ count: 1 }));
    const interactionFind = vi.fn(async () => (touched ? { id: "i-1" } : null));
    const prisma = {
      targetSequence: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: "seq-branch",
              spaceId: "ws",
              accountId: "acc-1",
              approvedByUserId: "user-1",
              outcomes: {},
              steps: [
                {
                  order: 1,
                  status: "sent",
                  sentAt: new Date("2026-11-04T13:00:00.000Z"),
                  delayDays: 0,
                  condition: null,
                  branch: null,
                },
                {
                  order: 2,
                  status: "pending",
                  sentAt: null,
                  delayDays: 2,
                  condition: "replied",
                  branch: "yes",
                },
                {
                  order: 3,
                  status: "pending",
                  sentAt: null,
                  delayDays: 3,
                  condition: "replied",
                  branch: "no",
                },
              ],
            },
          ])
          .mockResolvedValue([{ id: "seq-branch", name: "Follow-up" }]),
        updateMany: seqUpdateMany,
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => []),
        updateMany: stepUpdateMany,
        count: vi.fn(async () => 1),
      },
      targetInteraction: { findFirst: interactionFind, create: vi.fn(async () => ({})) },
    } as never;

    await dispatchDueSteps({
      prisma,
      now: NOW,
      replan: vi.fn(async () => ({ limitHits: [] })) as never,
      sender: { send: vi.fn() },
    });

    expect(interactionFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          accountId: "acc-1",
          kind: { in: ["email_received", "message_received", "call"] },
        }),
      }),
    );
    const paused = seqUpdateMany.mock.calls.some(
      (args) => (args as unknown as [{ data: { status?: string } }])[0].data.status === "paused",
    );
    const followedNo = seqUpdateMany.mock.calls.some(
      (args) =>
        (args as unknown as [{ data: { outcomes?: unknown } }])[0].data.outcomes !== undefined,
    );
    expect(paused).toBe(touched);
    expect(followedNo).toBe(!touched);
  });

  it("writes blocking waitReason on refusal, calls onAccountLost/onRefused, and resolves timed-out no branches automatically", async () => {
    const stepUpdateMany = vi.fn(async () => ({ count: 1 }));
    const seqUpdateMany = vi.fn(async () => ({ count: 1 }));
    const onAccountLost = vi.fn();
    const onRefused = vi.fn();
    const prisma = {
      targetSequence: {
        findMany: vi.fn(async () => [
          {
            id: "seq-branch",
            spaceId: "ws",
            approvedByUserId: "user-1",
            outcomes: {},
            steps: [
              {
                order: 1,
                status: "sent",
                sentAt: new Date("2026-11-04T13:00:00.000Z"), // 3 business days before NOW (Nov 9)
                delayDays: 0,
                condition: null,
                branch: null,
              },
              {
                order: 2,
                status: "pending",
                sentAt: null,
                delayDays: 2,
                condition: "replied",
                branch: "yes",
              },
              {
                order: 3,
                status: "pending",
                sentAt: null,
                delayDays: 3,
                condition: "replied",
                branch: "no",
              },
            ],
          },
        ]),
        updateMany: seqUpdateMany,
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => [step(4, { id: "st-4", channel: "whatsapp" })]),
        updateMany: stepUpdateMany,
        count: vi.fn(async () => 1),
      },
    } as never;

    await dispatchDueSteps({
      prisma,
      now: NOW,
      replan: vi.fn(async () => ({ limitHits: [] })) as never,
      sender: {
        send: vi.fn().mockRejectedValueOnce(new SequenceSendRefused("no_sender_account")),
      },
      onAccountLost,
      onRefused,
    });

    expect(stepUpdateMany).toHaveBeenCalledWith({
      where: {
        sequenceId: "seq-branch",
        spaceId: "ws",
        status: "pending",
        condition: "replied",
        branch: { not: "no" },
      },
      data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
    });
    expect(seqUpdateMany).toHaveBeenCalledWith({
      where: { id: "seq-branch", spaceId: "ws", status: "active" },
      data: { outcomes: { replied: "no" } },
    });
    expect(onAccountLost).toHaveBeenCalledWith("ws", "user-1", "whatsapp");
    expect(onRefused).toHaveBeenCalledWith(
      expect.objectContaining({
        sequenceId: "seq-1",
        stepId: "st-4",
        channel: "whatsapp",
        reason: "no_sender_account",
      }),
    );
  });

  it("keeps the step as sent when the outcome is uncertain, so it never goes out twice", async () => {
    const failing = { send: vi.fn().mockRejectedValue(new Error("503 from the provider")) };
    const t = setup([step(1)], { sender: failing });
    expect(await run(t)).toMatchObject({ sent: 0, uncertain: 1 });
    expect(t.claimStep).toHaveBeenCalledTimes(1);
    expect(t.claimStep).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "pending", sentAt: null } }),
    );
    // Its last step is spent, so the sequence is over rather than stuck active.
    expect(t.endSequence).toHaveBeenCalled();
  });

  it("leaves a sequence nobody approved alone", async () => {
    const t = setup([step(1, { sequence: sequenceRow({ approvedByUserId: null }) })]);
    expect(await run(t)).toMatchObject({ sent: 0 });
    expect(t.send).not.toHaveBeenCalled();
  });
});
