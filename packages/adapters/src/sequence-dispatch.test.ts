import { describe, expect, it, vi } from "vitest";
import type { SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps, SequenceSendRefused } from "./sequence-dispatch.js";

// 2026-10-30 is a Friday.
const APPROVED = new Date("2026-10-30T12:00:00.000Z");
const NOW = new Date("2026-11-02T12:00:00.000Z");

const contact = (overrides: Record<string, unknown> = {}) => ({
  id: "c-1",
  name: "Rita Souza",
  email: "rita@acme.example",
  phone: "+5511999990000",
  linkedinUrl: "https://linkedin.example/in/rita",
  ...overrides,
});

const step = (order: number, overrides: Record<string, unknown> = {}) => ({
  id: `st-${order}`,
  order,
  channel: "email",
  linkedinKind: "message",
  contactId: "c-1",
  contact: contact(),
  delayDays: 0,
  title: `Step ${order}`,
  subject: "Hello",
  body: "Hi there",
  status: "pending",
  sentAt: null,
  ...overrides,
});

const sequence = (steps: ReturnType<typeof step>[], overrides: Record<string, unknown> = {}) => ({
  id: "seq-1",
  accountId: "acc-1",
  spaceId: "ws",
  status: "active",
  approvedAt: APPROVED,
  approvedByUserId: "user-1",
  timezone: "America/Sao_Paulo",
  sendDays: [1, 2, 3, 4, 5],
  windowStart: "09:00",
  windowEnd: "17:00",
  dailyLimit: 3,
  intervalMinutes: 30,
  approvedByUser: { name: "Ana Lima" },
  account: { name: "Acme Cargas", segment: "Logística", domain: "acme.example" },
  steps,
  ...overrides,
});

function setup(
  sequences: unknown[],
  { claim = 1, sender }: { claim?: number; sender?: Partial<SequenceSender> } = {},
) {
  const findMany = vi.fn(async () => sequences);
  const claimStep = vi.fn(async () => ({ count: claim }));
  const endSequence = vi.fn(async () => ({ count: 1 }));
  const send = vi.fn(async () => {});
  const prisma = {
    targetSequence: { findMany, updateMany: endSequence },
    targetSequenceStep: { updateMany: claimStep },
  } as never;
  return {
    prisma,
    findMany,
    claimStep,
    endSequence,
    send,
    sender: { send, ...sender } as SequenceSender,
  };
}

describe("dispatchDueSteps", () => {
  it("sends nothing without a sender and does not even look", async () => {
    const { prisma, findMany } = setup([sequence([step(1)])]);
    expect(await dispatchDueSteps({ prisma, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("only looks at active sequences of accounts that are not archived", async () => {
    const { prisma, findMany, sender } = setup([]);
    await dispatchDueSteps({ prisma, sender, now: NOW });
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown }];
    expect(args[0].where).toEqual({ status: "active", account: { archivedAt: null } });
  });

  it("fills the variables of the subject and the body before sending", async () => {
    const { prisma, sender, send } = setup([
      sequence([
        step(1, {
          subject: "{{empresa}} e nós",
          body: "Oi {{primeiro_nome}}, aqui é {{remetente.nome}}. Como vai a {{conta.nome}}?",
        }),
      ]),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1, uncertain: 0 });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Acme Cargas e nós",
        body: "Oi Rita, aqui é Ana Lima. Como vai a Acme Cargas?",
      }),
    );
  });

  it("holds a step whose variable has no value: nothing is taken, sent or ended", async () => {
    const { prisma, sender, send, claimStep, endSequence } = setup([
      sequence([step(1, { body: "Setor {{conta.segmento}}" })], {
        account: { name: "Acme Cargas", segment: null, domain: null },
      }),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(claimStep).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(endSequence).not.toHaveBeenCalled();
  });

  it("holds a step with a variable nobody knows rather than sending the braces", async () => {
    const { prisma, sender, send } = setup([sequence([step(1, { subject: "Oi {{foo}}" })])]);
    await dispatchDueSteps({ prisma, sender, now: NOW });
    expect(send).not.toHaveBeenCalled();
  });

  describe("the schedule", () => {
    // Monday 2026-11-02, São Paulo is UTC-3: 12:00Z is 09:00, the start of the window.
    const sentAt = (iso: string, order: number) =>
      step(order, { status: "sent", sentAt: new Date(iso) });
    const due = (order: number) => step(order, { delayDays: 0 });

    it("holds a due step outside the hours of the window", async () => {
      const { prisma, sender, send, claimStep } = setup([sequence([step(1)])]);
      await dispatchDueSteps({ prisma, sender, now: new Date("2026-11-02T20:00:00.000Z") }); // 17:00
      await dispatchDueSteps({ prisma, sender, now: new Date("2026-11-02T11:59:00.000Z") }); // 08:59
      expect(send).not.toHaveBeenCalled();
      expect(claimStep).not.toHaveBeenCalled();
    });

    it("holds a due step on a day that was not chosen", async () => {
      const { prisma, sender, send } = setup([sequence([step(1)])]);
      await dispatchDueSteps({ prisma, sender, now: new Date("2026-11-07T15:00:00.000Z") }); // Saturday
      expect(send).not.toHaveBeenCalled();
    });

    it("stops at the daily limit, counting the day by the sequence's own clock", async () => {
      const steps = [
        sentAt("2026-11-02T12:00:00.000Z", 1),
        sentAt("2026-11-02T13:00:00.000Z", 2),
        sentAt("2026-11-02T14:00:00.000Z", 3),
        due(4),
      ];
      const { prisma, sender, send } = setup([sequence(steps)]);
      await dispatchDueSteps({ prisma, sender, now: new Date("2026-11-02T16:00:00.000Z") });
      expect(send).not.toHaveBeenCalled();
      // The next day the count starts again.
      const next = setup([sequence(steps)]);
      await dispatchDueSteps({
        prisma: next.prisma,
        sender: next.sender,
        now: new Date("2026-11-03T13:00:00.000Z"),
      });
      expect(next.send).toHaveBeenCalledTimes(1);
    });

    it("waits the interval after the last send", async () => {
      const steps = [sentAt("2026-11-02T15:00:00.000Z", 1), due(2)];
      const soon = setup([sequence(steps)]);
      await dispatchDueSteps({
        prisma: soon.prisma,
        sender: soon.sender,
        now: new Date("2026-11-02T15:29:00.000Z"),
      });
      expect(soon.send).not.toHaveBeenCalled();
      const later = setup([sequence(steps)]);
      await dispatchDueSteps({
        prisma: later.prisma,
        sender: later.sender,
        now: new Date("2026-11-02T15:30:00.000Z"),
      });
      expect(later.send).toHaveBeenCalledTimes(1);
    });

    it("follows the schedule of each sequence", async () => {
      const early = sequence([step(1)], { windowStart: "06:00", windowEnd: "08:00" });
      const { prisma, sender, send } = setup([early]);
      await dispatchDueSteps({ prisma, sender, now: new Date("2026-11-02T10:00:00.000Z") }); // 07:00
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it("sends the due step once and marks it sent", async () => {
    const { prisma, sender, send, claimStep } = setup([
      sequence([step(1), step(2, { delayDays: 3 })]),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1, uncertain: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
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
    expect(claimStep).toHaveBeenCalledWith({
      where: { id: "st-1", status: "pending" },
      data: { status: "sent", sentAt: NOW },
    });
  });

  it("dispatches LinkedIn connection requests with or without a note", async () => {
    const plain = setup([
      sequence([step(1, { channel: "linkedin", linkedinKind: "connection", body: "" })]),
    ]);
    expect(
      await dispatchDueSteps({ prisma: plain.prisma, sender: plain.sender, now: NOW }),
    ).toEqual({ sent: 1, uncertain: 0 });
    expect(plain.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "linkedin",
        linkedinKind: "connection",
        body: "",
      }),
    );

    const noted = setup([
      sequence([
        step(1, {
          channel: "linkedin",
          linkedinKind: "connection_note",
          body: "Oi {{primeiro_nome}}!",
        }),
      ]),
    ]);
    expect(
      await dispatchDueSteps({ prisma: noted.prisma, sender: noted.sender, now: NOW }),
    ).toEqual({ sent: 1, uncertain: 0 });
    expect(noted.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "linkedin",
        linkedinKind: "connection_note",
        body: "Oi Rita!",
      }),
    );
  });

  it("waits for a step that is not due yet", async () => {
    const lastSent = new Date("2026-11-02T09:00:00.000Z");
    const { prisma, sender, send } = setup([
      sequence([
        step(1, { status: "sent", sentAt: lastSent }),
        step(2, { delayDays: 3, channel: "linkedin" }),
      ]),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("ends the sequence after its last step", async () => {
    const { prisma, sender, endSequence } = setup([sequence([step(1)])]);
    await dispatchDueSteps({ prisma, sender, now: NOW });
    expect(endSequence).toHaveBeenCalledWith({
      where: { id: "seq-1", status: "active" },
      data: { status: "ended", endedBy: "completed" },
    });
  });

  it("keeps the sequence going while a step is left", async () => {
    const { prisma, sender, endSequence } = setup([sequence([step(1), step(2, { delayDays: 3 })])]);
    await dispatchDueSteps({ prisma, sender, now: NOW });
    expect(endSequence).not.toHaveBeenCalled();
  });

  it("sends one step per sequence per run", async () => {
    const { prisma, sender, send } = setup([sequence([step(1), step(2)])]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1, uncertain: 0 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("leaves a step alone when it has no contact or the contact lacks the address", async () => {
    const { prisma, sender, send, claimStep } = setup([
      sequence([step(1, { contactId: null, contact: null })], { id: "seq-a" }),
      sequence([step(1, { contact: contact({ email: null }) })], { id: "seq-b" }),
      sequence([step(1, { channel: "whatsapp", contact: contact({ phone: null }) })], {
        id: "seq-c",
      }),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(claimStep).not.toHaveBeenCalled();
  });

  it("does not send a step another run already took", async () => {
    const { prisma, sender, send } = setup([sequence([step(1)])], { claim: 0 });
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("puts the step back when the sender refused for good, and carries on", async () => {
    const failing = {
      send: vi.fn().mockRejectedValueOnce(new SequenceSendRefused("no_sender_account")),
    };
    const { prisma, sender, claimStep } = setup(
      [sequence([step(1)], { id: "seq-a" }), sequence([step(1, { id: "st-b" })], { id: "seq-b" })],
      { sender: failing },
    );
    failing.send.mockResolvedValueOnce(undefined);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1, uncertain: 0 });
    expect(claimStep).toHaveBeenCalledWith({
      where: { id: "st-1", status: "sent" },
      data: { status: "pending", sentAt: null },
    });
    expect(failing.send).toHaveBeenCalledTimes(2);
  });

  it("keeps the step as sent when the outcome is uncertain, so it never goes out twice", async () => {
    const failing = { send: vi.fn().mockRejectedValue(new Error("503 from the provider")) };
    const { prisma, sender, claimStep, endSequence } = setup([sequence([step(1)])], {
      sender: failing,
    });
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 1 });
    expect(claimStep).toHaveBeenCalledTimes(1);
    expect(claimStep).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "pending", sentAt: null } }),
    );
    // Its last step is spent, so the sequence is over rather than stuck active.
    expect(endSequence).toHaveBeenCalledWith({
      where: { id: "seq-1", status: "active" },
      data: { status: "ended", endedBy: "completed" },
    });
  });

  it("leaves a sequence nobody approved alone", async () => {
    const { prisma, sender, send } = setup([sequence([step(1)], { approvedByUserId: null })]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0, uncertain: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});
