import type { SequenceChannel } from "@althius/contracts";
import { LinkedinLogo, WhatsappLogo } from "@phosphor-icons/react";

/**
 * Third-party brand colors, kept here and nowhere else: they are other companies' marks, not the product's
 * palette, so they do not belong among the semantic tokens.
 */
const WHATSAPP_GREEN = "#25D366";
const LINKEDIN_BLUE = "#0A66C2";
const GMAIL = { blue: "#4285F4", green: "#34A853", yellow: "#FBBC04", red: "#EA4335" };

function GmailMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0">
      <path fill={GMAIL.blue} d="M2 7.2V18a1 1 0 0 0 1 1h3v-8.8z" />
      <path fill={GMAIL.green} d="M22 7.2V18a1 1 0 0 1-1 1h-3v-8.8z" />
      <path fill={GMAIL.yellow} d="M22 7.2V6a2 2 0 0 0-3.2-1.6L18 5v5.2z" />
      <path
        fill={GMAIL.red}
        d="M2 7.2V6a2 2 0 0 1 3.2-1.6L12 9.5l6.8-5.1L18 5v5.2L12 14.7 6 10.2V5l-.8-.6z"
      />
    </svg>
  );
}

/** The channel's own mark in its brand colors, so a row reads by its logo before its name. Decorative: the name sits beside it. */
export function ChannelMark({ channel }: { channel: SequenceChannel }) {
  if (channel === "email") return <GmailMark />;
  if (channel === "whatsapp") {
    return (
      <WhatsappLogo
        aria-hidden="true"
        weight="fill"
        color={WHATSAPP_GREEN}
        className="size-5 shrink-0"
      />
    );
  }
  return (
    <LinkedinLogo
      aria-hidden="true"
      weight="fill"
      color={LINKEDIN_BLUE}
      className="size-5 shrink-0"
    />
  );
}
