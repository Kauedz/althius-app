import type { ConnectorCall, ConnectorEvent } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { parseMailboxMessages, readMailboxReplies } from "./mailbox-replies.js";

const NOW = new Date("2026-11-23T12:00:00.000Z");

describe("parseMailboxMessages", () => {
  it("reads Gmail's messages, wherever Composio put the list", () => {
    const messages = [
      {
        messageId: "g-1",
        sender: "Rita Souza <Rita@Acme.example>",
        subject: "Re: Proposta",
        messageText: "Pode ser na quinta.",
        messageTimestamp: "2026-11-23T10:00:00Z",
      },
      { messageId: "g-2", sender: "no address here", messageTimestamp: "2026-11-23T10:00:00Z" },
    ];
    for (const data of [{ messages }, { data: { messages } }, JSON.stringify({ messages })]) {
      expect(parseMailboxMessages("gmail", data)).toEqual([
        {
          id: "g-1",
          from: "rita@acme.example",
          subject: "Re: Proposta",
          preview: "Pode ser na quinta.",
          receivedAt: new Date("2026-11-23T10:00:00Z"),
        },
      ]);
    }
  });

  it("reads Outlook's messages as Microsoft Graph lists them", () => {
    const data = {
      value: [
        {
          id: "o-1",
          from: { emailAddress: { address: "joao@acme.example", name: "João" } },
          subject: "Re: Reunião",
          bodyPreview: "Fechado.",
          receivedDateTime: "2026-11-23T09:00:00Z",
        },
      ],
    };
    expect(parseMailboxMessages("outlook", data)).toEqual([
      {
        id: "o-1",
        from: "joao@acme.example",
        subject: "Re: Reunião",
        preview: "Fechado.",
        receivedAt: new Date("2026-11-23T09:00:00Z"),
      },
    ]);
  });
});

function setup(options: {
  provider?: string;
  messages: unknown;
  contacts?: Array<{ id: string; accountId: string; account: { assignedUserId: string | null } }>;
  seen?: boolean;
  failing?: boolean;
}) {
  const execute = vi.fn(async function* (_call: ConnectorCall, _context: unknown) {
    if (options.failing) {
      yield { type: "error", message: "token expired" } as ConnectorEvent;
      return;
    }
    yield { type: "result", data: options.messages } as ConnectorEvent;
  });
  const interactionCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "i-1",
    ...data,
  }));
  const seenCreate = vi.fn(async () => ({}));
  const prisma = {
    connection: {
      findMany: vi.fn(async () => [
        {
          id: "conn-1",
          spaceId: "ws",
          userId: "u-owner",
          provider: options.provider ?? "gmail",
          displayName: "Mailbox",
          providerRef: null,
        },
      ]),
    },
    mailboxMessageSeen: {
      findUnique: vi.fn(async () => (options.seen ? { messageId: "g-1" } : null)),
      create: seenCreate,
    },
    targetAccount: {
      findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null, assignedUserId: "u-owner" })),
    },
    targetContact: {
      findMany: vi.fn(async () => options.contacts ?? []),
      findFirst: vi.fn(async () => ({
        id: "c-1",
        email: "rita@acme.example",
        phone: null,
        linkedinUrl: null,
        handles: [],
      })),
    },
    targetInteraction: { create: interactionCreate },
    targetSequence: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      findMany: vi.fn(async () => []),
    },
    replyNotice: { createMany: vi.fn(async () => ({ count: 1 })) },
    contactWatch: { findMany: vi.fn(async () => []) },
    spaceMember: { findMany: vi.fn(async () => [{ userId: "u-owner" }]) },
  };
  return { prisma, execute, interactionCreate, seenCreate };
}

const gmailReply = {
  messages: [
    {
      messageId: "g-1",
      sender: "Rita <rita@acme.example>",
      subject: "Re: Proposta",
      messageText: "Pode ser na quinta.",
      messageTimestamp: "2026-11-23T10:00:00Z",
    },
  ],
};
const rita = { id: "c-1", accountId: "acc-1", account: { assignedUserId: "u-owner" } };

describe("readMailboxReplies", () => {
  it("puts a contact's reply on their account as the mailbox owner's conversation", async () => {
    const { prisma, execute, interactionCreate, seenCreate } = setup({
      messages: gmailReply,
      contacts: [rita],
    });
    const onRecorded = vi.fn();
    const result = await readMailboxReplies({
      prisma: prisma as never,
      composio: async () => ({ execute }),
      now: NOW,
      onRecorded,
    });
    expect(result).toEqual({ mailboxes: 1, recorded: 1, failed: 0 });
    const [call] = execute.mock.calls[0] as unknown as [ConnectorCall];
    expect(call.tool).toBe("GMAIL_FETCH_EMAILS");
    expect(String((call.args as { query: string }).query)).toContain("in:inbox -from:me after:");
    expect(interactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: "acc-1",
        contactId: "c-1",
        kind: "email_received",
        channel: "email",
        address: "rita@acme.example",
        origin: "mailbox",
        viaUserId: "u-owner",
        note: "Re: Proposta\nPode ser na quinta.",
      }),
    });
    expect(seenCreate).toHaveBeenCalledWith({ data: { connectionId: "conn-1", messageId: "g-1" } });
    expect(onRecorded).toHaveBeenCalledWith("ws");
  });

  it("lists an Outlook inbox with Outlook's own call", async () => {
    const { prisma, execute } = setup({ provider: "outlook", messages: { value: [] } });
    await readMailboxReplies({
      prisma: prisma as never,
      composio: async () => ({ execute }),
      now: NOW,
    });
    const [call] = execute.mock.calls[0] as unknown as [ConnectorCall];
    expect(call.tool).toBe("OUTLOOK_LIST_MESSAGES");
    expect(call.args).toMatchObject({
      folder: "inbox",
      received_date_time_ge: "2026-11-21T12:00:00.000Z",
    });
  });

  it("puts a message on no account twice, and none from a stranger", async () => {
    const again = setup({ messages: gmailReply, contacts: [rita], seen: true });
    await readMailboxReplies({
      prisma: again.prisma as never,
      composio: async () => ({ execute: again.execute }),
      now: NOW,
    });
    expect(again.interactionCreate).not.toHaveBeenCalled();

    const stranger = setup({ messages: gmailReply, contacts: [] });
    await readMailboxReplies({
      prisma: stranger.prisma as never,
      composio: async () => ({ execute: stranger.execute }),
      now: NOW,
    });
    expect(stranger.interactionCreate).not.toHaveBeenCalled();
    expect(stranger.seenCreate).toHaveBeenCalled();
  });

  it("guesses nothing when the address belongs to two contacts of other people", async () => {
    const { prisma, execute, interactionCreate } = setup({
      messages: gmailReply,
      contacts: [
        { id: "c-1", accountId: "acc-1", account: { assignedUserId: "u-other" } },
        { id: "c-2", accountId: "acc-2", account: { assignedUserId: null } },
      ],
    });
    await readMailboxReplies({
      prisma: prisma as never,
      composio: async () => ({ execute }),
      now: NOW,
    });
    expect(interactionCreate).not.toHaveBeenCalled();
  });

  it("counts a mailbox that cannot be read and does nothing while Composio is off", async () => {
    const broken = setup({ messages: gmailReply, failing: true });
    expect(
      await readMailboxReplies({
        prisma: broken.prisma as never,
        composio: async () => ({ execute: broken.execute }),
        now: NOW,
      }),
    ).toEqual({ mailboxes: 1, recorded: 0, failed: 1 });
    expect(
      await readMailboxReplies({
        prisma: broken.prisma as never,
        composio: async () => undefined,
        now: NOW,
      }),
    ).toEqual({ mailboxes: 0, recorded: 0, failed: 0 });
  });
});
