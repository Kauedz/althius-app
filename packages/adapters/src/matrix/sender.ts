// Sends a sequence step through a Matrix bridge, from the account the sender connected: WhatsApp as a chat with the
// number, one message per block of text, and LinkedIn as a message to the profile. E-mail is not a bridge's job.
// Every failure is one of two things for the dispatcher: a refusal for good (nothing went out) or an error it leaves
// alone (the outcome is unknown, which includes a failure after some blocks went out).
import { randomUUID } from "node:crypto";
import type { SequenceChannel } from "@althius/contracts";
import { whatsappBlocks } from "@althius/contracts";
import type { SequenceSender } from "../sequence-dispatch.js";
import { SequenceSendRefused } from "../sequence-dispatch.js";
import type { MatrixClient, MatrixNetwork } from "./client.js";
import { MatrixRequestError } from "./client.js";

export interface MatrixLogins {
  /** The bridge login of this person in this space for the channel, or null when they have none connected. */
  loginFor(spaceId: string, userId: string, channel: SequenceChannel): Promise<string | null>;
}

const NETWORK_OF: Partial<Record<SequenceChannel, MatrixNetwork>> = {
  whatsapp: "whatsapp",
  linkedin: "linkedin",
};

/** The international number the bridge resolves: digits with a leading plus. */
export function whatsappIdentifier(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  // A Brazilian number written without its country code.
  return `+${digits.length <= 11 && !phone.trim().startsWith("+") ? `55${digits}` : digits}`;
}

/** The public profile identifier (`/in/<profile>`). */
export function linkedinIdentifier(profileUrl: string): string | null {
  const found =
    /^https?:\/\/(?:[a-z0-9-]+\.)?linkedin\.com\/in\/([^/?#]+)(?:\/[^?#]*)?(?:[?#].*)?$/i.exec(
      profileUrl.trim(),
    );
  if (!found?.[1]) return null;
  try {
    return decodeURIComponent(found[1]);
  } catch {
    return found[1];
  }
}

/** Remembers the chat opened for a contact, so a reply in it is found for them. */
export interface MatrixChats {
  remember(chat: {
    spaceId: string;
    userId: string;
    accountId: string;
    contactId: string | null;
    roomId: string;
    /** The channel the chat talks on and the person's address there, so their reply is recorded with them. */
    channel: "whatsapp" | "linkedin";
    address: string | null;
    /** The person's Matrix user, when the bridge said it, so what they wrote is told from what the owner did. */
    personMxid?: string;
  }): Promise<void>;
  /** Remembers who a contact is on the network when an invitation went out and no chat exists yet. */
  rememberPerson?(person: {
    spaceId: string;
    userId: string;
    channel: "linkedin";
    personMxid: string;
    accountId: string;
    contactId: string | null;
    address: string | null;
  }): Promise<void>;
}

export function createMatrixSequenceSender(deps: {
  client: MatrixClient;
  logins: MatrixLogins;
  chats?: MatrixChats | undefined;
  /** The wait between two WhatsApp blocks, so they arrive as separate messages in order. */
  pause?: (ms: number) => Promise<void>;
}): SequenceSender {
  const { client, logins } = deps;
  const pause = deps.pause ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  return {
    async send(message) {
      const network = NETWORK_OF[message.channel];
      if (!network) throw new SequenceSendRefused("channel_not_bridged");
      const loginId = await logins.loginFor(message.spaceId, message.senderUserId, message.channel);
      if (!loginId) throw new SequenceSendRefused("no_sender_account");
      const identifier =
        message.channel === "whatsapp"
          ? message.to.phone
            ? whatsappIdentifier(message.to.phone)
            : null
          : message.to.linkedinUrl
            ? linkedinIdentifier(message.to.linkedinUrl)
            : null;
      if (!identifier) {
        throw new SequenceSendRefused(
          message.channel === "whatsapp" ? "invalid_phone" : "linkedin_profile_invalid",
        );
      }
      const isConnection =
        message.channel === "linkedin" &&
        (message.linkedinKind === "connection" || message.linkedinKind === "connection_note");
      const texts = isConnection
        ? []
        : message.channel === "whatsapp"
          ? whatsappBlocks(message.body)
          : [message.body];
      if (!isConnection && (texts.length === 0 || texts.every((text) => !text.trim()))) {
        throw new SequenceSendRefused("empty_message");
      }
      if (
        message.channel === "linkedin" &&
        message.linkedinKind === "connection_note" &&
        !message.body.trim()
      ) {
        throw new SequenceSendRefused("empty_message");
      }

      const userId = message.senderUserId;
      let sent = 0;
      try {
        await client.ensureUser(userId);
        // The saved id may not be the one the bridge uses; a person has one login per network, so the bridge's own
        // list decides, and an empty one means the account is no longer connected there.
        const known = await client.logins(userId, network);
        const login = known.includes(loginId) ? loginId : known[0];
        if (!login) throw new SequenceSendRefused("no_sender_account");
        if (isConnection) {
          const invited = await client.sendConnectionRequest(
            userId,
            login,
            identifier,
            message.linkedinKind === "connection_note" ? message.body : undefined,
          );
          sent += 1;
          // Once they accept and write, the bridge opens a chat Althius did not ask for: knowing who they are ties it
          // to them. The invitation went out already, so failing to note it changes nothing about the send.
          if (invited?.personMxid && message.accountId && deps.chats?.rememberPerson) {
            await deps.chats
              .rememberPerson({
                spaceId: message.spaceId,
                userId,
                channel: "linkedin",
                personMxid: invited.personMxid,
                accountId: message.accountId,
                contactId: message.contactId ?? null,
                address: message.to.linkedinUrl ?? null,
              })
              .catch(() => undefined);
          }
          return;
        }
        if (message.channel === "whatsapp" && typeof client.resolveIdentifier === "function") {
          const valid = await client.resolveIdentifier(userId, "whatsapp", login, identifier);
          if (!valid) throw new SequenceSendRefused("whatsapp_unavailable", identifier);
        }
        const { roomId, personMxid } = await client.startChat(userId, network, login, identifier);
        await client.joinRoom(userId, roomId);
        if (deps.chats && message.accountId) {
          // Before anything goes out: without the chat a reply could not be found, so the step waits and retries.
          await deps.chats
            .remember({
              spaceId: message.spaceId,
              userId,
              accountId: message.accountId,
              contactId: message.contactId ?? null,
              roomId,
              channel: message.channel === "whatsapp" ? "whatsapp" : "linkedin",
              ...(personMxid ? { personMxid } : {}),
              address:
                (message.channel === "whatsapp" ? message.to.phone : message.to.linkedinUrl) ??
                null,
            })
            .catch(() => {
              throw new SequenceSendRefused("chat_not_saved");
            });
        }
        for (const [index, text] of texts.entries()) {
          if (index > 0) await pause(1200);
          await client.sendText(userId, roomId, text, randomUUID());
          sent += 1;
        }
      } catch (error) {
        // Refused before anything went out: nothing to undo. Once a block went out, the rest is unknown. The bridge
        // keeps listing a login the network signed out, and says so only when asked to send: that is a lost account
        // to connect again, not a failure of this step.
        if (error instanceof MatrixRequestError && sent === 0) {
          if (error.status === 403 && /not logged in/i.test(error.message)) {
            throw new SequenceSendRefused("no_sender_account", error.message);
          }
          throw new SequenceSendRefused(error.code ?? `http_${error.status}`, error.message);
        }
        throw error;
      }
    },
  };
}
