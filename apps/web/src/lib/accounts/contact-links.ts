import type { Contact, InteractionChannel, InteractionKind } from "@althius/contracts";

type Reachable = Pick<Contact, "email" | "phone" | "linkedinUrl">;

/** A web address, with https added when it was typed without; anything else is not a link. */
export function webAddress(value: string): string | null {
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** The digits WhatsApp wants: with the country code, which a Brazilian number written without one lacks. */
function whatsappDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.length <= 11 ? `55${digits}` : digits;
}

/** The address that opens a conversation with the contact on a channel, or null when the contact has no way there. */
export function linkOnChannel(contact: Reachable, channel: InteractionChannel): string | null {
  if (channel === "email") return contact.email ? `mailto:${contact.email}` : null;
  if (channel === "phone") {
    const dial = contact.phone?.replace(/[^\d+]/g, "");
    return dial ? `tel:${dial}` : null;
  }
  if (channel === "whatsapp") {
    const digits = contact.phone ? whatsappDigits(contact.phone) : null;
    return digits ? `https://wa.me/${digits}` : null;
  }
  return contact.linkedinUrl ? webAddress(contact.linkedinUrl) : null;
}

/**
 * Where the contact was reached when the touch did not say: an e-mail was by e-mail, a call by phone, and a message on
 * the channel the contact can be written on, WhatsApp before LinkedIn before e-mail.
 */
export function inferredChannel(
  kind: InteractionKind,
  contact: Reachable | undefined,
): InteractionChannel | null {
  if (kind === "email_sent" || kind === "email_received") return "email";
  if (kind === "call") return "phone";
  if (!contact) return null;
  if (kind === "message_sent" || kind === "message_received") {
    if (linkOnChannel(contact, "whatsapp")) return "whatsapp";
    if (linkOnChannel(contact, "linkedin")) return "linkedin";
    if (linkOnChannel(contact, "email")) return "email";
  }
  return null;
}

/** How to answer: the channel and the address that opens it, from where the touch happened or where it most likely did. */
export function replyLink(
  kind: InteractionKind,
  channel: InteractionChannel | null,
  contact: Reachable | undefined,
): { channel: InteractionChannel; href: string } | null {
  if (!contact) return null;
  const known = channel ?? inferredChannel(kind, contact);
  if (!known) return null;
  const href = linkOnChannel(contact, known);
  return href ? { channel: known, href } : null;
}
