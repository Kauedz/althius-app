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
