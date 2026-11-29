import type { SequenceChannel } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Mail } from "lucide-react";
import type { ReactNode } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";

/** The two networks lucide does not draw, in the same thin outline as its envelope. */
const LINE_MARKS: Record<Exclude<SequenceChannel, "email">, ReactNode> = {
  linkedin: (
    <>
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect width="4" height="12" x="2" y="9" />
      <circle cx="4" cy="4" r="2" />
    </>
  ),
  whatsapp: (
    <>
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      <path
        d="M13.8 16.6a1 1 0 0 0 1.2-.3l.4-.5a2 2 0 0 1 1.6-.8h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.5.4a1 1 0 0 0-.3 1.2 14 14 0 0 0 6.4 6.4"
        transform="translate(6.6 5.8) scale(0.5)"
        strokeWidth={3.2}
      />
    </>
  ),
};

const BRANDED: Record<Exclude<SequenceChannel, "email">, string> = {
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
};

/**
 * The channel's mark: one plain outline per channel, all drawn alike, so a channel reads the same wherever it is
 * listed. Where the person connects it, `branded` draws LinkedIn and WhatsApp with their own logos, the same
 * component the connectors use. E-mail has no brand of its own, since it goes out from Gmail or Outlook. Decorative:
 * the name sits beside it.
 */
export function ChannelMark({
  channel,
  size = 20,
  branded = false,
  className,
}: {
  channel: SequenceChannel;
  size?: number;
  branded?: boolean;
  className?: string;
}) {
  const shared = {
    "aria-hidden": true as const,
    "data-channel": channel,
    className: cn("shrink-0 text-muted-foreground", className),
    // Inline size so a parent's icon sizing cannot shrink it.
    style: { width: size, height: size },
  };
  if (channel === "email") return <Mail {...shared} strokeWidth={1.6} />;
  if (branded) {
    return (
      <span
        aria-hidden="true"
        data-channel={channel}
        className={cn("inline-flex shrink-0", className)}
        style={{ width: size, height: size }}
      >
        <ConnectorMark name={BRANDED[channel]} slug={channel} size={size} />
      </span>
    );
  }
  return (
    <svg
      {...shared}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {LINE_MARKS[channel]}
    </svg>
  );
}
