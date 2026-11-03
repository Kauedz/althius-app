import type { LinkedinKind, SequenceChannel } from "./sequences.js";

/** Where a person sends a step by hand: the link that opens it, and what has to be pasted in. */
export interface ManualSend {
  url: string;
  /** What to copy and paste, for a channel whose link cannot carry the text. */
  copy?: string;
  /** WhatsApp reads better as short messages, so the text comes in blocks; the link carries the first one. */
  blocks?: string[];
}

/** One WhatsApp message per paragraph: split on blank lines, without the empty ones. */
export function whatsappBlocks(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
}

/** Digits with a country code: a Brazilian number written without one gets 55. */
function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  if (phone.trim().startsWith("+")) return digits;
  return digits.length <= 11 ? `55${digits}` : digits;
}

const crlf = (text: string) => text.replace(/\r?\n/g, "\r\n");

function webAddress(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The link that sends a step by hand, with its variables already filled. E-mail and WhatsApp open with the text in
 * place; LinkedIn cannot take text from a link, so it opens the profile and the text is copied. Null when the contact
 * has no address for the channel.
 */
export function manualSend(input: {
  channel: SequenceChannel;
  linkedinKind: LinkedinKind;
  subject: string | null;
  body: string;
  contact: { email: string | null; phone: string | null; linkedinUrl: string | null };
}): ManualSend | null {
  const { channel, linkedinKind, subject, body, contact } = input;
  if (channel === "email") {
    if (!contact.email) return null;
    const query = [
      ...(subject ? [`subject=${encodeURIComponent(subject)}`] : []),
      `body=${encodeURIComponent(crlf(body))}`,
    ].join("&");
    return { url: `mailto:${contact.email}?${query}` };
  }
  if (channel === "whatsapp") {
    const number = contact.phone ? whatsappNumber(contact.phone) : null;
    const blocks = whatsappBlocks(body);
    if (!number || blocks.length === 0) return null;
    return {
      url: `https://wa.me/${number}?text=${encodeURIComponent(blocks[0] ?? "")}`,
      blocks,
    };
  }
  const url = contact.linkedinUrl ? webAddress(contact.linkedinUrl) : null;
  if (!url) return null;
  return linkedinKind === "connection" || !body.trim() ? { url } : { url, copy: body };
}
