import type { SequenceChannel } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { useId } from "react";
import { BrandScribble } from "../../components/scribble/brand-scribble";
import { CHANNEL_LOGOS } from "./channel-logos";

/**
 * The channel's own logo — the brand's official artwork in its real colors — with the same light
 * pencil-scribble treatment as the connector logos, so a row reads by its logo before its name.
 * Decorative: the name sits beside it.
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
  const id = `channel-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const logo = CHANNEL_LOGOS[channel];
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-channel={channel}
      className={cn("shrink-0 overflow-visible select-none", className)}
      // Inline size so a parent's icon sizing cannot shrink it.
      style={{ width: size, height: size }}
    >
      <BrandScribble id={id} logo={logo} size={size} seedKey={channel} />
    </svg>
  );
}
