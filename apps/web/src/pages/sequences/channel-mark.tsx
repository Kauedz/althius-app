import { EnvelopeSimple, LinkedinLogo, WhatsappLogo } from "@phosphor-icons/react";
import type { SequenceChannel } from "@rakazo/contracts";

const MARKS = {
  email: EnvelopeSimple,
  linkedin: LinkedinLogo,
  whatsapp: WhatsappLogo,
} satisfies Record<SequenceChannel, typeof EnvelopeSimple>;

/** The channel's own mark, so a row reads by its logo before its name. Decorative: the name sits beside it. */
export function ChannelMark({ channel }: { channel: SequenceChannel }) {
  const Mark = MARKS[channel];
  return <Mark aria-hidden="true" weight="fill" className="size-5 shrink-0" />;
}
