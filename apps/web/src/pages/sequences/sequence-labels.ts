import { useLingui } from "@lingui/react/macro";
import type { SequenceChannel } from "@rakazo/contracts";

export function useChannelLabels(): Record<SequenceChannel, string> {
  const { t } = useLingui();
  return { email: t`Email`, linkedin: t`LinkedIn`, whatsapp: t`WhatsApp` };
}
