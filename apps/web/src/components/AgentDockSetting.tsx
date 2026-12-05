import { Label, Switch } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useEffect, useId, useState } from "react";
import { desktopBridge } from "../lib/desktop";
import { SettingsRow } from "./SettingsRows";

/** Turns the desktop agent dock on or off; absent in a browser and on older desktop releases. */
export function AgentDockSetting() {
  const id = useId();
  const dock = desktopBridge()?.agentDock;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!dock) return;
    let active = true;
    void dock.isOpen().then((value) => {
      if (active) setOpen(value);
    });
    const stop = dock.onChanged(setOpen);
    return () => {
      active = false;
      stop();
    };
  }, [dock]);
  if (!dock) return null;
  return (
    <SettingsRow
      label={
        <Label htmlFor={id} className="text-[14px] font-normal text-foreground">
          <Trans>Agent dock</Trans>
        </Label>
      }
      control={
        <Switch
          id={id}
          data-testid="agent-dock-toggle"
          checked={open}
          onCheckedChange={(checked) => {
            setOpen(checked);
            void dock.setOpen(checked).then(setOpen);
          }}
        />
      }
    />
  );
}
