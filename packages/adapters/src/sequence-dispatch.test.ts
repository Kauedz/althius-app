import { describe, expect, it, vi } from "vitest";
import type { SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps } from "./sequence-dispatch.js";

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
  status: "active",
  approvedAt: APPROVED,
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
    expect(await dispatchDueSteps({ prisma, now: NOW })).toEqual({ sent: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("only looks at active sequences of accounts that are not archived", async () => {
    const { prisma, findMany, sender } = setup([]);
    await dispatchDueSteps({ prisma, sender, now: NOW });
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown }];
    expect(args[0].where).toEqual({ status: "active", account: { archivedAt: null } });
  });

  it("sends the due step once and marks it sent", async () => {
    const { prisma, sender, send, claimStep } = setup([
      sequence([step(1), step(2, { delayDays: 3 })]),
    ]);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      channel: "email",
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
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0 });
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
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1 });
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
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(claimStep).not.toHaveBeenCalled();
  });

  it("does not send a step another run already took", async () => {
    const { prisma, sender, send } = setup([sequence([step(1)])], { claim: 0 });
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("puts the step back and carries on when the sender fails", async () => {
    const failing = { send: vi.fn().mockRejectedValueOnce(new Error("offline")) };
    const { prisma, sender, claimStep, send } = setup(
      [sequence([step(1)], { id: "seq-a" }), sequence([step(1, { id: "st-b" })], { id: "seq-b" })],
      { sender: failing },
    );
    failing.send.mockResolvedValueOnce(undefined);
    expect(await dispatchDueSteps({ prisma, sender, now: NOW })).toEqual({ sent: 1 });
    expect(claimStep).toHaveBeenCalledWith({
      where: { id: "st-1", status: "sent" },
      data: { status: "pending", sentAt: null },
    });
    expect(send).not.toHaveBeenCalled();
    expect(failing.send).toHaveBeenCalledTimes(2);
  });
});
