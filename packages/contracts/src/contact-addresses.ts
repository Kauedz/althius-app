import type { ContactHandleKind, InteractionChannel, InteractionKind } from "./accounts.js";

/** The kind of address a channel talks on. A phone serves both calls and WhatsApp. */
export function handleKindForChannel(channel: InteractionChannel): ContactHandleKind {
  return channel === "email" ? "email" : channel === "linkedin" ? "linkedin" : "phone";
}

/** The channel a touch went over when it said none and its kind tells: an e-mail by e-mail, a call by phone. */
export function channelOfKind(kind: InteractionKind): InteractionChannel | null {
  if (kind === "email_sent" || kind === "email_received") return "email";
  if (kind === "call") return "phone";
  return null;
}

/**
 * The comparable form of an address, so +55 11 98765-4321 and 11987654321 are one number, an e-mail ignores case, and
 * linkedin.com/in/ana/ is https://www.linkedin.com/in/ana. Not for display: what the person typed is what is kept.
 */
export function addressKey(kind: ContactHandleKind, value: string): string {
  const trimmed = value.trim();
  if (kind === "email") return trimmed.toLowerCase();
  if (kind === "instagram") {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?instagram\.com\//, "")
      .replace(/^@+/, "")
      .replace(/[?#/].*$/, "");
  }
  if (kind === "linkedin") {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "");
  }
  const digits = trimmed.replace(/\D/g, "");
  // A Brazilian number written without the country code is the same number with it.
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

/** Whether an address typed for a channel is a usable one: an e-mail with @, a phone with enough digits, a profile. */
export function isUsableAddress(kind: ContactHandleKind, value: string): boolean {
  const trimmed = value.trim();
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  if (kind === "phone") return trimmed.replace(/\D/g, "").length >= 10;
  if (kind === "instagram") {
    const clean = addressKey("instagram", trimmed);
    return /^[a-z0-9._]{1,30}$/i.test(clean);
  }
  return /linkedin\.com\//i.test(trimmed);
}

/** The channels a sequence can reach a contact on: an e-mail, a LinkedIn profile, or a phone known to be on WhatsApp. */
export function reachableChannels(contact: {
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  whatsappStatus?: string | null;
  handles?: readonly { kind: string; value: string }[] | null;
}): { email: boolean; linkedin: boolean; whatsapp: boolean } {
  const handles = contact.handles ?? [];
  const has = (kind: ContactHandleKind, primary: string | null | undefined) =>
    (primary ? isUsableAddress(kind, primary) : false) ||
    handles.some((handle) => handle.kind === kind && isUsableAddress(kind, handle.value));
  return {
    email: has("email", contact.email),
    linkedin: has("linkedin", contact.linkedinUrl),
    // Only the phone that was asked about: an unchecked number is not known to be on WhatsApp.
    whatsapp:
      contact.whatsappStatus === "valid" &&
      Boolean(contact.phone && isUsableAddress("phone", contact.phone)),
  };
}

/** Whether a sequence has any way to reach this contact. */
export function isReachableContact(contact: Parameters<typeof reachableChannels>[0]): boolean {
  const channels = reachableChannels(contact);
  return channels.email || channels.linkedin || channels.whatsapp;
}
