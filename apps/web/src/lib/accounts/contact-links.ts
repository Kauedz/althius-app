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

type WithHandles = Reachable & { handles?: Contact["handles"] };

/** One way to open a conversation with a person on a channel: their number, e-mail or profile. */
export interface ContactAddress {
  value: string;
  label: string | null;
  href: string;
  /** The contact's own column, not one of the extra handles. */
  primary: boolean;
}

const handleKindOf = (channel: InteractionChannel) =>
  channel === "email" ? "email" : channel === "linkedin" ? "linkedin" : "phone";

/** Comparable form of an address, so +55 11 98765-4321 and 11987654321 are the same number. */
export function sameAddress(channel: InteractionChannel, a: string, b: string): boolean {
  if (channel === "email") return a.trim().toLowerCase() === b.trim().toLowerCase();
  if (channel === "linkedin") return webAddress(a) === webAddress(b);
  const digits = (value: string) => whatsappDigits(value) ?? value.replace(/\D/g, "");
  return digits(a) === digits(b);
}

/**
 * Every way to reach the contact on a channel, the primary one first, each with the link that opens it. A phone serves
 * both calls and WhatsApp. An address that cannot become a link (a short number, a broken URL) is left out.
 */
export function addressesOn(contact: WithHandles, channel: InteractionChannel): ContactAddress[] {
  const kind = handleKindOf(channel);
  const primary =
    kind === "email" ? contact.email : kind === "linkedin" ? contact.linkedinUrl : contact.phone;
  const all = [
    ...(primary ? [{ value: primary, label: null, primary: true }] : []),
    ...(contact.handles ?? [])
      .filter((handle) => handle.kind === kind)
      .map((handle) => ({ value: handle.value, label: handle.label, primary: false })),
  ];
  const out: ContactAddress[] = [];
  for (const entry of all) {
    if (out.some((known) => sameAddress(channel, known.value, entry.value))) continue;
    const href = linkOnChannel(
      { email: entry.value, phone: entry.value, linkedinUrl: entry.value },
      channel,
    );
    if (href) out.push({ ...entry, href });
  }
  return out;
}

/** A Brazilian number as people write it, +55 (11) 98765-4321; anything else as it was typed. */
export function formatPhone(value: string): string {
  const digits = whatsappDigits(value);
  if (!digits?.startsWith("55") || (digits.length !== 12 && digits.length !== 13)) return value;
  const area = digits.slice(2, 4);
  const rest = digits.slice(4);
  return `+55 (${area}) ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
}

/** How an address reads on screen: a formatted number, the e-mail, or the profile path without https://www. */
export function addressText(channel: InteractionChannel, value: string): string {
  if (channel === "email") return value;
  if (channel === "linkedin") return value.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return formatPhone(value);
}

/**
 * Where "open" goes for a touch: the channel, every address of the person there, and which of them the touch used, so
 * the one used comes first and is marked.
 */
export function replyTargets(
  kind: InteractionKind,
  channel: InteractionChannel | null,
  contact: WithHandles | undefined,
  address?: string | null,
): { channel: InteractionChannel; options: ContactAddress[]; used: string | null } | null {
  if (!contact) return null;
  const known = channel ?? inferredChannel(kind, contact);
  if (!known) return null;
  const options = addressesOn(contact, known);
  if (options.length === 0) return null;
  const used = address ? (options.find((o) => sameAddress(known, o.value, address)) ?? null) : null;
  const ordered = used ? [used, ...options.filter((o) => o !== used)] : options;
  return { channel: known, options: ordered, used: used?.value ?? null };
}

/**
 * Where "write an e-mail" goes: the compose window of the person's connected Gmail, in a new tab, or the computer's
 * mail app when no Gmail is connected.
 */
export function emailHref(address: string, gmail: boolean): string {
  return gmail
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(address)}`
    : `mailto:${address}`;
}
