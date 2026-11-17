import { describe, expect, it, vi } from "vitest";
import { createSequenceDispatcher, senderAvailability } from "./sequence-dispatcher.js";

// 2026-11-09 is a Monday; 12:00Z is 09:00 in São Paulo, inside the window.
const NOW = new Date("2026-11-09T13:00:00.000Z");

const sequence = {
  id: "seq-1",
  spaceId: "ws",
  accountId: "acc-1",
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
  account: { name: "Acme Cargas", segment: null, domain: "acme.example" },
};

const dueEmail = {
  id: "st-1",
  order: 1,
  channel: "email",
  linkedinKind: "message",
  contactId: "c-1",
  contact: {
    id: "c-1",
    name: "Rita Souza",
    role: null,
    email: "rita@acme.example",
    phone: null,
    linkedinUrl: null,
  },
  title: "Intro",
  subject: "Hello",
  body: "Hi {{primeiro_nome}}",
  status: "pending",
  scheduledAt: new Date("2026-11-09T12:00:00.000Z"),
  sequenceId: "seq-1",
  sequence,
};

const replan = async () => ({ limitHits: [] });

/** A database that has one person with an active sequence and these steps due. */
function database(due: unknown[], claim = vi.fn(async () => ({ count: 1 }))) {
  return {
    prisma: {
      targetSequence: {
        findMany: vi.fn(async () => [{ spaceId: "ws", approvedByUserId: "user-1" }]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => due),
        updateMany: claim,
        count: vi.fn(async () => 0),
      },
    } as never,
    claim,
  };
}

describe("createSequenceDispatcher", () => {
  it("does nothing, and does not even look, while no route is configured", async () => {
    const { prisma } = database([dueEmail]);
    const run = createSequenceDispatcher({ prisma, now: () => NOW, replan });
    expect(await run()).toEqual({ sent: 0, uncertain: 0, limitHits: [] });
    expect(
      (prisma as unknown as { targetSequence: { findMany: ReturnType<typeof vi.fn> } })
        .targetSequence.findMany,
    ).not.toHaveBeenCalled();
  });
});

describe("through a Matrix bridge", () => {
  const whatsappStep = {
    ...dueEmail,
    channel: "whatsapp",
    subject: null,
    body: "Hi",
    contact: { ...dueEmail.contact, phone: "11999998888" },
  };

  function bridged(login: string | null) {
    const { prisma, claim } = database([whatsappStep]);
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
      replan,
    });
    return { dispatch, client, claim };
  }

  it("sends WhatsApp through the bridge when the person connected through it", async () => {
    const { dispatch, client } = bridged("login-1");
    expect(await dispatch()).toMatchObject({ sent: 1, uncertain: 0 });
    expect(client.sendText).toHaveBeenCalled();
  });

  it("gives the step back when the person has no bridge login", async () => {
    const { dispatch, client, claim } = bridged(null);
    expect(await dispatch()).toMatchObject({ sent: 0, uncertain: 0 });
    expect(client.sendText).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenLastCalledWith({
      where: { id: "st-1", status: "sent" },
      data: {
        status: "pending",
        sentAt: null,
        scheduledAt: null,
        waitReason: "no_account",
        waitDetail: null,
      },
    });
  });
});

describe("e-mail through the person's Gmail", () => {
  function mailed(mailbox: boolean) {
    const { prisma, claim } = database([dueEmail]);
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
      replan,
    });
    return { dispatch, execute, claim };
  }

  it("sends through Gmail when the person connected it", async () => {
    const { dispatch, execute } = mailed(true);
    expect(await dispatch()).toMatchObject({ sent: 1, uncertain: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("gives the step back when the person has no Gmail connected", async () => {
    const { dispatch, execute, claim } = mailed(false);
    expect(await dispatch()).toMatchObject({ sent: 0, uncertain: 0 });
    expect(execute).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(2);
  });
});

describe("senderAvailability", () => {
  const mailRoute = (connected: boolean) => ({
    resolve: (async () => ({ execute: vi.fn() })) as never,
    connections: {
      forUser: vi.fn(async () =>
        connected ? { id: "c", provider: "gmail", displayName: "Gmail", providerRef: "x" } : null,
      ),
    },
  });
  const matrixRoute = (login: string | null) => ({
    client: {} as never,
    logins: { loginFor: vi.fn(async () => login) },
  });

  it("finds e-mail in the person's Gmail and WhatsApp or LinkedIn in a bridged login", async () => {
    const available = senderAvailability({ mail: mailRoute(true), matrix: matrixRoute("login-1") });
    expect(await available("ws", "u1", "email")).toBe(true);
    expect(await available("ws", "u1", "whatsapp")).toBe(true);
    expect(await available("ws", "u1", "linkedin")).toBe(true);
  });

  it("says there is no account when the person connected nothing for the channel", async () => {
    const available = senderAvailability({ mail: mailRoute(false), matrix: matrixRoute(null) });
    expect(await available("ws", "u1", "email")).toBe(false);
    expect(await available("ws", "u1", "whatsapp")).toBe(false);
    expect(await senderAvailability({})("ws", "u1", "whatsapp")).toBe(false);
  });

  it("does not read a Gmail for a WhatsApp step", async () => {
    const mail = mailRoute(true);
    const available = senderAvailability({ mail, matrix: matrixRoute(null) });
    expect(await available("ws", "u1", "whatsapp")).toBe(false);
    expect(mail.connections.forUser).not.toHaveBeenCalled();
  });

  it("marks bridge accounts as lost when DB says connected yet client.logins returns empty", async () => {
    const onAccountLost = vi.fn();
    const available = senderAvailability(
      {
        matrix: {
          client: { logins: vi.fn(async () => []) } as never,
          logins: { loginFor: vi.fn(async () => "5511970384606") },
        },
      },
      { onAccountLost },
    );
    expect(await available("ws", "u1", "whatsapp")).toBe(false);
    expect(onAccountLost).toHaveBeenCalledWith("ws", "u1", "whatsapp");
  });
});
