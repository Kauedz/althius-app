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

function setup({
  credentials = true,
  account = "uni-1" as string | null,
}: {
  credentials?: boolean;
  account?: string | null;
} = {}) {
  const findMany = vi.fn(async () => [dueEmail]);
  const claim = vi.fn(async () => ({ count: 1 }));
  const endSequence = vi.fn(async () => ({ count: 1 }));
  const sendEmail = vi.fn(async () => ({ id: "m-1", message_id: null }));
  const accountFor = vi.fn(async () => account);
  const prisma = {
    targetSequence: { findMany, updateMany: endSequence },
    targetSequenceStep: { updateMany: claim },
  } as never;
  const unipile = {
    resolve: vi.fn(async () =>
      credentials ? { bridge: { sendEmail } as never, webhookSecret: "s" } : undefined,
    ),
  };
  const run = createSequenceDispatcher({
    prisma,
    unipile,
    accounts: { accountFor },
    now: () => NOW,
  });
  return { run, findMany, claim, sendEmail, accountFor };
}

describe("createSequenceDispatcher", () => {
  it("does nothing, and does not even look, while Unipile has no credentials", async () => {
    const { run, findMany, sendEmail } = setup({ credentials: false });
    expect(await run()).toEqual({ sent: 0, uncertain: 0 });
    expect(findMany).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends the due e-mail from the approver's connected account, variables filled", async () => {
    const { run, sendEmail, accountFor } = setup();
    expect(await run()).toEqual({ sent: 1, uncertain: 0 });
    expect(accountFor).toHaveBeenCalledWith("ws", "user-1", "email");
    expect(sendEmail).toHaveBeenCalledWith("uni-1", {
      to: [{ email: "rita@acme.example", display_name: "Rita Souza" }],
      subject: "Hello",
      plain_text: "Hi Rita",
    });
  });

  it("gives the step back when the approver has no connected account for the channel", async () => {
    const { run, sendEmail, claim } = setup({ account: null });
    expect(await run()).toEqual({ sent: 0, uncertain: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenLastCalledWith({
      where: { id: "st-1", status: "sent" },
      data: { status: "pending", sentAt: null },
    });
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

  function bridged(login: string | null, unipileOn: boolean) {
    const prisma = {
      targetSequence: {
        findMany: vi.fn(async () => [{ ...dueEmail, steps: [whatsappStep] }]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      targetSequenceStep: { updateMany: vi.fn(async () => ({ count: 1 })) },
    } as never;
    const client = {
      ensureUser: vi.fn(async () => {}),
      logins: vi.fn(async () => ["login-1"]),
      startChat: vi.fn(async () => ({ roomId: "!r:x" })),
      joinRoom: vi.fn(async () => {}),
      sendText: vi.fn(async () => {}),
    };
    const startChat = vi.fn(async () => ({ id: "chat-1" }));
    const dispatch = createSequenceDispatcher({
      prisma,
      unipile: {
        resolve: vi.fn(async () =>
          unipileOn ? ({ bridge: { startChat }, webhookSecret: "w" } as never) : undefined,
        ),
      },
      accounts: { accountFor: vi.fn(async () => "uni-1") },
      matrix: { client: client as never, logins: { loginFor: vi.fn(async () => login) } },
      now: () => NOW,
    });
    return { dispatch, client, startChat };
  }

  it("sends WhatsApp through the bridge when the person connected through it", async () => {
    const { dispatch, client, startChat } = bridged("login-1", true);
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(client.sendText).toHaveBeenCalled();
    expect(startChat).not.toHaveBeenCalled();
  });

  it("sends through Unipile when the person has no bridge login", async () => {
    const { dispatch, client, startChat } = bridged(null, true);
    await dispatch();
    expect(client.sendText).not.toHaveBeenCalled();
    expect(startChat).toHaveBeenCalled();
  });

  it("sends through the bridge alone when Unipile is not set up", async () => {
    const { dispatch, client } = bridged("login-1", false);
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(client.sendText).toHaveBeenCalled();
  });
});

describe("e-mail through the person's Gmail", () => {
  function mailed(mailbox: boolean, unipileOn: boolean) {
    const prisma = {
      targetSequence: {
        findMany: vi.fn(async () => [dueEmail]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      targetSequenceStep: { updateMany: vi.fn(async () => ({ count: 1 })) },
    } as never;
    const execute = vi.fn(async function* () {
      yield { type: "result" as const, data: {} };
    });
    const sendEmail = vi.fn(async () => ({ id: "m-1", message_id: null }));
    const dispatch = createSequenceDispatcher({
      prisma,
      unipile: {
        resolve: vi.fn(async () =>
          unipileOn ? ({ bridge: { sendEmail }, webhookSecret: "w" } as never) : undefined,
        ),
      },
      accounts: { accountFor: vi.fn(async () => "uni-1") },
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
    return { dispatch, execute, sendEmail };
  }

  it("sends through Gmail when the person connected it, even with Unipile set up", async () => {
    const { dispatch, execute, sendEmail } = mailed(true, true);
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends through Unipile when the person has no Gmail connected", async () => {
    const { dispatch, execute, sendEmail } = mailed(false, true);
    await dispatch();
    expect(execute).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalled();
  });

  it("sends through Gmail alone when Unipile is not set up", async () => {
    const { dispatch, execute } = mailed(true, false);
    expect(await dispatch()).toEqual({ sent: 1, uncertain: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
