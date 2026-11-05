import { describe, expect, it, vi } from "vitest";
import { createSequenceDispatcher } from "./sequence-dispatcher.js";

// 2026-10-30 is a Friday; the first step is due as soon as the sequence is approved.
const APPROVED = new Date("2026-10-30T12:00:00.000Z");
const NOW = new Date("2026-11-02T12:00:00.000Z");

const dueEmail = {
  id: "seq-1",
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
  account: { name: "Acme Cargas", segment: null, domain: "acme.example" },
  steps: [
    {
      id: "st-1",
      order: 1,
      channel: "email",
      contactId: "c-1",
      contact: {
        id: "c-1",
        name: "Rita Souza",
        role: null,
        email: "rita@acme.example",
        phone: null,
        linkedinUrl: null,
      },
      delayDays: 0,
      title: "Intro",
      subject: "Hello",
      body: "Hi {{primeiro_nome}}",
      status: "pending",
      sentAt: null,
    },
  ],
};

describe("createSequenceDispatcher", () => {
  it("does nothing, and does not even look, while no route is configured", async () => {
    const findMany = vi.fn(async () => [dueEmail]);
    const run = createSequenceDispatcher({
      prisma: {
        targetSequence: { findMany, updateMany: vi.fn() },
        targetSequenceStep: { updateMany: vi.fn() },
      } as never,
      now: () => NOW,
    });
    expect(await run()).toEqual({ sent: 0, uncertain: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe("through a Matrix bridge", () => {
  const whatsappStep = {
    ...dueEmail.steps[0],
    channel: "whatsapp",
    subject: null,
    body: "Hi",
    contact: { ...dueEmail.steps[0]?.contact, phone: "11999998888" },
  };

  function bridged(login: string | null) {
    const claim = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      targetSequence: {
        findMany: vi.fn(async () => [{ ...dueEmail, steps: [whatsappStep] }]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      targetSequenceStep: { updateMany: claim },
    } as never;
    const client = {
      ensureUser: vi.fn(async () => {}),
      logins: vi.fn(async () => ["login-1"]),
      startChat: vi.fn(async () => ({ roomId: "!r:x" })),
      joinRoom: vi.fn(async () => {}),
      sendText: vi.fn(async () => {}),
    };
    const dispatch = createSequenceDispatcher({
      prisma,
      matrix: { client: client as never, logins: { loginFor: vi.fn(async () => login) } },
      now: () => NOW,
    });
    return { dispatch, client, claim };
  }

  it("sends WhatsApp through the bridge when the person connected through it", async () => {
    const { dispatch, client } = bridged("login-1");
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(client.sendText).toHaveBeenCalled();
  });

  it("gives the step back when the person has no bridge login", async () => {
    const { dispatch, client, claim } = bridged(null);
    expect(await dispatch()).toEqual({ sent: 0, uncertain: 0 });
    expect(client.sendText).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenLastCalledWith({
      where: { id: "st-1", status: "sent" },
      data: { status: "pending", sentAt: null },
    });
  });
});

describe("e-mail through the person's Gmail", () => {
  function mailed(mailbox: boolean) {
    const claim = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      targetSequence: {
        findMany: vi.fn(async () => [dueEmail]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      targetSequenceStep: { updateMany: claim },
    } as never;
    const execute = vi.fn(async function* () {
      yield { type: "result" as const, data: {} };
    });
    const dispatch = createSequenceDispatcher({
      prisma,
      mail: {
        resolve: async () => ({ execute }),
        connections: {
          forUser: vi.fn(async () =>
            mailbox
              ? { id: "conn-1", provider: "gmail", displayName: "Gmail", providerRef: "ca_1" }
              : null,
          ),
        },
      },
      now: () => NOW,
    });
    return { dispatch, execute, claim };
  }

  it("sends through Gmail when the person connected it", async () => {
    const { dispatch, execute } = mailed(true);
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("gives the step back when the person has no Gmail connected", async () => {
    const { dispatch, execute, claim } = mailed(false);
    expect(await dispatch()).toEqual({ sent: 0, uncertain: 0 });
    expect(execute).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(2);
  });
});
