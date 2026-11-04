// Sends a sequence step through Unipile, deciding by channel (the prototype's send-step and send-chat-step, reduced to
// the part that needs no database): e-mail from the sender's mailbox, WhatsApp as a chat with the number, LinkedIn as
// a message to a connection or an invitation with the note otherwise. Whose account sends is not decided here: the
// resolver says. Every failure is one of two things for the dispatcher: a refusal for good (nothing went out) or an
// error it leaves alone (the outcome is unknown).
import type { SequenceChannel } from "@althius/contracts";
import type { SequenceMessage, SequenceSender } from "../sequence-dispatch.js";
import { SequenceSendRefused } from "../sequence-dispatch.js";
import type { UnipileBridge } from "./bridge.js";
import { failureKind, UnipileChatRequestError, UnipileRequestError } from "./errors.js";

export interface SenderAccounts {
  /** The Unipile account of this person in this space for the channel, or null when they have none connected. */
  accountFor(spaceId: string, userId: string, channel: SequenceChannel): Promise<string | null>;
}

/** LinkedIn's invitation note: the longest one a paid account may add. A longer message is refused, never cut. */
export const DEFAULT_INVITE_NOTE_LIMIT = 300;

/**
 * The WhatsApp id for Unipile: the international number as digits plus `@s.whatsapp.net`.
 * unconfirmed: Unipile also returns `@lid` ids; both are accepted but the destination is always the number.
 */
export function toWhatsAppUserId(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `${digits}@s.whatsapp.net` : null;
}

/** The public profile identifier (`/in/<profile>`), which Unipile accepts to find the native id. */
export function linkedInIdentifier(profileUrl: string): string | null {
  const found = /^https:\/\/www\.linkedin\.com\/in\/([^/?#]+)\/?$/i.exec(profileUrl.trim());
  return found?.[1] ? decodeURIComponent(found[1]) : null;
}

/** A definite refusal of Unipile becomes the provider's reason; anything else is rethrown untouched. */
async function guarded<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (failureKind(error) === "definite_refusal" && error instanceof UnipileChatRequestError) {
      throw new SequenceSendRefused(error.reason ?? `http_${error.status}`);
    }
    throw error;
  }
}

export function createUnipileSequenceSender(deps: {
  bridge: UnipileBridge;
  accounts: SenderAccounts;
  inviteNoteLimit?: number;
}): SequenceSender {
  const { bridge, accounts } = deps;
  const inviteNoteLimit = deps.inviteNoteLimit ?? DEFAULT_INVITE_NOTE_LIMIT;

  async function linkedIn(accountId: string, message: SequenceMessage) {
    const identifier = message.to.linkedinUrl ? linkedInIdentifier(message.to.linkedinUrl) : null;
    if (!identifier) throw new SequenceSendRefused("linkedin_profile_invalid");
    // The lookup sends nothing, so any failure of it is safe to try again; only the profile's absence is final.
    const profile = await bridge
      .getLinkedInProfile(accountId, identifier)
      .catch((error: unknown) => {
        if (error instanceof UnipileRequestError && error.status === 404) {
          throw new SequenceSendRefused("linkedin_profile_not_found");
        }
        throw new SequenceSendRefused("profile_lookup_failed");
      });
    if (profile.firstDegree === null) throw new SequenceSendRefused("linkedin_relation_unknown");
    if (profile.firstDegree) {
      await guarded(() =>
        bridge.startChat(accountId, { userId: profile.providerId, text: message.body }),
      );
      return;
    }
    if ([...message.body].length > inviteNoteLimit) {
      throw new SequenceSendRefused("invite_note_too_long");
    }
    await guarded(() =>
      bridge.sendInvitation(accountId, { userId: profile.providerId, message: message.body }),
    );
  }

  return {
    async send(message) {
      const accountId = await accounts.accountFor(
        message.spaceId,
        message.senderUserId,
        message.channel,
      );
      if (!accountId) throw new SequenceSendRefused("no_sender_account");
      if (message.channel === "email") {
        await guarded(() =>
          bridge.sendEmail(accountId, {
            to: [{ email: message.to.email ?? "", display_name: message.to.name }],
            subject: message.subject ?? "",
            plain_text: message.body,
          }),
        );
      } else if (message.channel === "whatsapp") {
        const userId = message.to.phone ? toWhatsAppUserId(message.to.phone) : null;
        if (!userId) throw new SequenceSendRefused("invalid_phone");
        await guarded(() => bridge.startChat(accountId, { userId, text: message.body }));
      } else {
        await linkedIn(accountId, message);
      }
    },
  };
}
