import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Bell, BellOff } from "lucide-react";
import { IconTooltip } from "../../components/IconTooltip";

/** Turns on or off hearing when this contact replies. */
export function WatchButton({
  watching,
  onChange,
}: {
  watching: boolean;
  onChange: (watching: boolean) => void;
}) {
  const { t } = useLingui();
  const label = watching ? t`Stop notifying me when they reply` : t`Notify me when they reply`;
  return (
    <IconTooltip label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={watching}
        onClick={() => onChange(!watching)}
      >
        {watching ? <Bell aria-hidden="true" /> : <BellOff aria-hidden="true" />}
      </Button>
    </IconTooltip>
  );
}
