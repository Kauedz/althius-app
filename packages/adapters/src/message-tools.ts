// Sends one message right now, outside any sequence, when a person asks a bot to. The person approves every send on
// a card before this runs, so nothing here decides whether to send, only how: from the account they connected for the
// channel, to the address they approved. A refusal means nothing went out; any other failure means it may have.
import {
  LINKEDIN_NOTE_MAX_LENGTH,
  LinkedinKindSchema,
  SEQUENCE_STEP_BODY_MAX_LENGTH,
  SequenceChannelSchema,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createInteraction } from "@althius/db";
import { z } from "zod";
import type { SequenceMessage, SequenceSender } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

export interface MessageToolDeps {
  prisma: PrismaClient;
  /** Sends through the person's connected accounts, the way sequences do. Absent when nothing can send. */
  outbound?: SequenceSender | undefined;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
}

/** The note kept on the account's history: the start of what was sent. */
const HISTORY_NOTE_LENGTH = 300;

const MessageSendInput = z
  .object({
    channel: SequenceChannelSchema,
    /** Only read for LinkedIn: message (default), connection, or connection_note. */
    linkedinKind: LinkedinKindSchema.default("message"),
    /** The address: an e-mail, a phone number with its country code, or a LinkedIn profile address. */
    to: z.string().trim().min(3).max(300),
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().max(SEQUENCE_STEP_BODY_MAX_LENGTH).default(""),
    /** A contact of the space the message is for, so it is written on their account and a reply is found. */
    contactId: z.string().min(1).max(200).optional(),
  })
  .refine((input) => input.channel !== "email" || Boolean(input.subject), {
    message: "An e-mail needs a subject",
    path: ["subject"],
  })
  .refine(
    (input) =>
      input.body !== "" || (input.channel === "linkedin" && input.linkedinKind === "connection"),
    {
      message: "A message needs a body",
      path: ["body"],
    },
  )
  .refine(
    (input) =>
      !(input.channel === "linkedin" && input.linkedinKind === "connection_note") ||
      input.body.length <= LINKEDIN_NOTE_MAX_LENGTH,
    {
      message: `A connection note takes up to ${LINKEDIN_NOTE_MAX_LENGTH} characters`,
      path: ["body"],
    },
  );

export async function messageSend(
  deps: MessageToolDeps,
  input: { spaceId: string; userId: string; botId?: string | undefined; args: unknown },
) {
  if (!deps.outbound) return { error: "Sending messages is not set up." };
  const parsed = MessageSendInput.safeParse(input.args);
  if (!parsed.success) {
    return {
      error: parsed.error.issues
        .map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message))
        .join("; "),
    };
  }
  const { channel, linkedinKind, to, subject, body, contactId } = parsed.data;

  const contact = contactId
    ? await deps.prisma.targetContact.findFirst({
        where: { id: contactId, spaceId: input.spaceId },
        select: { id: true, name: true, accountId: true },
      })
    : null;
  if (contactId && !contact) return { error: "Contact not found." };

  const isPlainConnection = channel === "linkedin" && linkedinKind === "connection";
  const message: SequenceMessage = {
    channel,
    ...(channel === "linkedin" && linkedinKind !== "message" ? { linkedinKind } : {}),
    spaceId: input.spaceId,
    senderUserId: input.userId,
    to: {
      name: contact?.name ?? to,
      email: channel === "email" ? to : null,
      phone: channel === "whatsapp" ? to : null,
      linkedinUrl: channel === "linkedin" ? to : null,
    },
    subject: channel === "email" ? (subject ?? null) : null,
    body: isPlainConnection ? "" : body,
    ...(contact ? { accountId: contact.accountId, contactId: contact.id } : {}),
  };

  try {
    await deps.outbound.send(message);
  } catch (error) {
    if (error instanceof SequenceSendRefused) {
      if (error.reason === "no_sender_account") {
        return {
          error: `Not sent: ${error.reason}. Connect the account for this channel on the Sequences page.`,
        };
      }
      return {
        error: `Not sent: ${error.detail ?? error.reason}.`,
      };
    }
    return {
      uncertain: true,
      error:
        "The send could not be confirmed and the message may have gone out. Do not send it again; tell the user to check.",
    };
  }

  if (contact) {
    // The message went out; a failure to write it down must not make the bot send it again.
    await createInteraction(
      deps.prisma,
      input.spaceId,
      {
        accountId: contact.accountId,
        contactId: contact.id,
        kind: channel === "email" ? "email_sent" : "message_sent",
        channel,
        address: to,
        note: (isPlainConnection ? "LinkedIn connection request" : body).slice(
          0,
          HISTORY_NOTE_LENGTH,
        ),
      },
      {
        createdByBotId: input.botId ?? null,
        createdByUserId: input.userId,
        origin: "bot",
        // It went out from the person's own account, so it is theirs to read like the rest of that conversation.
        viaUserId: input.userId,
        // Where it really went, even when the contact does not list that address yet.
        trustAddress: true,
      },
    )
      .then(() => deps.onAccountChange?.(input.spaceId))
      .catch(() => undefined);
  }
  return {
    ok: true,
    channel,
    ...(channel === "linkedin" && linkedinKind !== "message" ? { linkedinKind } : {}),
    to,
  };
}
