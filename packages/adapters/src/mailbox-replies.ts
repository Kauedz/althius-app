// Reads the replies that reach the mailboxes people connected for their sequences (Gmail or Outlook, through
// Composio) and puts the ones a contact sent on the contact's account as an e-mail received: it pauses the account's
// sequence and tells who follows the contact, like a reply on WhatsApp or LinkedIn. The conversation is the mailbox
// owner's: only they and the account's assignee read it.
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { createInteraction, createReplyNotices, REPLY_NOTE_LENGTH } from "@althius/db";
import { MAILBOX_PROVIDERS } from "./composio-email-sender.js";

/** One message that arrived in a mailbox. */
export interface MailboxMessage {
  id: string;
  /** The sender's address, lowercased. */
  from: string;
  subject: string;
  preview: string;
  receivedAt: Date;
}

/** How far back each pass looks; a message read before is skipped, so passes may overlap. */
const LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;
/** Most messages read from one mailbox in a pass. */
const MAX_MESSAGES = 50;
/** How long one mailbox may take before the pass moves on. */
const READ_TIMEOUT_MS = 30_000;
/** Mailboxes read at the same time. */
const PARALLEL = 4;

const ADDRESS = /<?([^\s<>"]+@[^\s<>"]+\.[^\s<>"]+)>?\s*$/;

function addressOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ADDRESS.exec(value.trim())?.[1]?.toLowerCase() ?? null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function dateOf(value: unknown): Date | null {
  if (typeof value === "number") return new Date(value < 1e12 ? value * 1000 : value);
  if (typeof value !== "string" || !value) return null;
  if (/^\d+$/.test(value)) return dateOf(Number(value));
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** The list a provider answered with, wherever Composio put it: `data`, `response_data`, or a JSON string. */
function listIn(data: unknown, keys: readonly string[], depth = 0): unknown[] {
  if (depth > 4 || data === null || data === undefined) return [];
  if (typeof data === "string") {
    try {
      return listIn(JSON.parse(data), keys, depth + 1);
    } catch {
      return [];
    }
  }
  if (Array.isArray(data)) return data;
  if (typeof data !== "object") return [];
  const body = data as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(body[key])) return body[key] as unknown[];
  }
  for (const key of ["data", "response_data", "result"]) {
    const found = listIn(body[key], keys, depth + 1);
    if (found.length > 0) return found;
  }
  return [];
}

/** The messages of a Gmail or Outlook answer, as far as each can be read; one that cannot is left out. */
export function parseMailboxMessages(provider: string, data: unknown): MailboxMessage[] {
  const out: MailboxMessage[] = [];
  if (provider === "outlook") {
    for (const raw of listIn(data, ["value", "messages"])) {
      const m = raw as {
        id?: unknown;
        from?: { emailAddress?: { address?: unknown } };
        subject?: unknown;
        bodyPreview?: unknown;
        receivedDateTime?: unknown;
      };
      const from = addressOf(m.from?.emailAddress?.address);
      const receivedAt = dateOf(m.receivedDateTime);
      if (typeof m.id !== "string" || !from || !receivedAt) continue;
      out.push({
        id: m.id,
        from,
        subject: text(m.subject),
        preview: text(m.bodyPreview),
        receivedAt,
      });
    }
    return out;
  }
  for (const raw of listIn(data, ["messages", "emails"])) {
    const m = raw as Record<string, unknown> & { preview?: { body?: unknown; subject?: unknown } };
    const id = m.messageId ?? m.message_id ?? m.id;
    const from = addressOf(m.sender ?? m.from);
    const receivedAt = dateOf(m.messageTimestamp ?? m.message_timestamp ?? m.internalDate);
    if (typeof id !== "string" || !from || !receivedAt) continue;
    out.push({
      id,
      from,
      subject: text(m.subject) || text(m.preview?.subject),
      preview: text(m.messageText ?? m.message_text) || text(m.preview?.body) || text(m.snippet),
      receivedAt,
    });
  }
  return out;
}

/** How each mailbox lists what arrived in its inbox since a moment. */
function listCall(provider: string, since: Date) {
  return provider === "outlook"
    ? {
        tool: "OUTLOOK_LIST_MESSAGES",
        args: {
          folder: "inbox",
          top: MAX_MESSAGES,
          received_date_time_ge: since.toISOString(),
          select: ["id", "from", "subject", "bodyPreview", "receivedDateTime"],
        },
      }
    : {
        tool: "GMAIL_FETCH_EMAILS",
        args: {
          query: `in:inbox -from:me after:${Math.floor(since.getTime() / 1000)}`,
          max_results: MAX_MESSAGES,
          include_payload: false,
        },
      };
}

interface Mailbox {
  id: string;
  spaceId: string;
  userId: string;
  provider: string;
  displayName: string;
  providerRef: string | null;
}

async function readMailbox(
  composio: Pick<ConnectorProvider, "execute">,
  mailbox: Mailbox,
  since: Date,
): Promise<MailboxMessage[]> {
  const context: AdapterContext = {
    operationId: "mailbox.replies",
    traceId: "mailbox.replies",
    spaceId: mailbox.spaceId,
    userId: mailbox.userId,
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    connectedConnections: [
      {
        id: mailbox.id,
        connectorId: "composio",
        externalId: mailbox.provider,
        displayName: mailbox.displayName,
        ...(mailbox.providerRef ? { providerRef: mailbox.providerRef } : {}),
      },
    ],
    connectedProviders: [mailbox.provider],
  };
  for await (const event of composio.execute(
    { ...listCall(mailbox.provider, since), executionId: randomUUID() },
    context,
  )) {
    if (event.type === "error") throw new Error(`Mailbox could not be read: ${event.message}`);
    if (event.type === "result") return parseMailboxMessages(mailbox.provider, event.data);
  }
  return [];
}

type ReplyDb = Parameters<typeof createInteraction>[0] &
  Parameters<typeof createReplyNotices>[0] &
  Pick<PrismaClient, "connection" | "mailboxMessageSeen">;

/**
 * The one contact an address belongs to in the mailbox's space: on the mailbox owner's own accounts first. Two that
 * both fit are no answer, so nothing is guessed.
 */
async function contactFor(prisma: ReplyDb, mailbox: Mailbox, address: string) {
  const contacts = await prisma.targetContact.findMany({
    where: {
      spaceId: mailbox.spaceId,
      account: { archivedAt: null },
      OR: [
        { email: { equals: address, mode: "insensitive" } },
        { handles: { some: { kind: "email", value: address } } },
      ],
    },
    select: { id: true, accountId: true, account: { select: { assignedUserId: true } } },
    take: 5,
  });
  if (contacts.length <= 1) return contacts[0] ?? null;
  const own = contacts.filter((contact) => contact.account.assignedUserId === mailbox.userId);
  return own.length === 1 ? (own[0] ?? null) : null;
}

/**
 * One pass over every connected mailbox: what a contact sent since the last days goes on their account once. A
 * mailbox that fails is skipped until the next pass; the others go on. `prisma` must see every space.
 */
export async function readMailboxReplies(deps: {
  prisma: ReplyDb;
  /** The Composio provider, or undefined while it is not set up. */
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  now?: Date;
  /** A reply was recorded in the space: tell the page and the people who follow the contact. */
  onRecorded?: (spaceId: string) => void;
}): Promise<{ mailboxes: number; recorded: number; failed: number }> {
  const composio = await deps.composio();
  if (!composio) return { mailboxes: 0, recorded: 0, failed: 0 };
  const mailboxes = await deps.prisma.connection.findMany({
    where: {
      connectorId: "composio",
      provider: { in: [...MAILBOX_PROVIDERS] },
      status: "connected",
    },
    select: {
      id: true,
      spaceId: true,
      userId: true,
      provider: true,
      displayName: true,
      providerRef: true,
    },
  });
  const since = new Date((deps.now ?? new Date()).getTime() - LOOKBACK_MS);
  let recorded = 0;
  let failed = 0;

  const one = async (mailbox: Mailbox) => {
    const messages = await readMailbox(composio, mailbox, since);
    for (const message of messages) {
      const key = { connectionId: mailbox.id, messageId: message.id };
      if (
        await deps.prisma.mailboxMessageSeen.findUnique({ where: { connectionId_messageId: key } })
      ) {
        continue;
      }
      const contact = await contactFor(deps.prisma, mailbox, message.from);
      if (contact) {
        const note = [message.subject.trim(), message.preview.replace(/\s+/g, " ").trim()]
          .filter(Boolean)
          .join("\n")
          .slice(0, REPLY_NOTE_LENGTH);
        const result = await createInteraction(
          deps.prisma,
          mailbox.spaceId,
          {
            accountId: contact.accountId,
            contactId: contact.id,
            kind: "email_received",
            channel: "email",
            address: message.from,
            occurredAt: message.receivedAt.toISOString(),
            ...(note ? { note } : {}),
          },
          { origin: "mailbox", trustAddress: true, viaUserId: mailbox.userId },
        );
        if (result.ok) {
          recorded += 1;
          await createReplyNotices(deps.prisma, result.value);
          deps.onRecorded?.(mailbox.spaceId);
        }
      }
      // Read once, whether or not it was a contact's: a stranger's message is not looked at again.
      await deps.prisma.mailboxMessageSeen.create({ data: key }).catch(() => undefined);
    }
  };

  for (let start = 0; start < mailboxes.length; start += PARALLEL) {
    const batch = mailboxes.slice(start, start + PARALLEL);
    const results = await Promise.allSettled(batch.map(one));
    failed += results.filter((result) => result.status === "rejected").length;
  }
  return { mailboxes: mailboxes.length, recorded, failed };
}
