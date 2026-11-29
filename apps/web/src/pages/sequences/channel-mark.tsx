import type { SequenceChannel } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Mail } from "lucide-react";
import { ConnectorMark } from "../../components/scribble/connector-mark";

const BRANDED: Record<Exclude<SequenceChannel, "email">, string> = {
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
};

/**
 * The channel's logo. LinkedIn and WhatsApp are drawn by the same component the connectors use, so a channel and its
 * connector are never two different pictures. E-mail has no brand: it goes out from Gmail or Outlook, so it gets a
 * plain envelope. Decorative: the name sits beside it.
 */
export function ChannelMark({
  channel,
  size = 20,
  className,
}: {
  channel: SequenceChannel;
  size?: number;
  className?: string;
}) {
  if (channel === "email") {
    return (
      <Mail
        aria-hidden="true"
        data-channel="email"
        strokeWidth={1.6}
        className={cn("shrink-0 text-muted-foreground", className)}
        // Inline size so a parent's icon sizing cannot shrink it.
        style={{ width: size, height: size }}
      />
    );
  }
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
