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
  spaceId: "ws",
  status: "active",
  approvedAt: APPROVED,
  approvedByUserId: "user-1",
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
