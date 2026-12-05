import type { AlthiusDesktopOverlay } from "@althius/contracts";
import { Label, Switch } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import { desktopBridge } from "../lib/desktop";
import { SettingsRow } from "./SettingsRows";

function OverlaySwitch({
  overlay,
  label,
  testId,
}: {
  overlay: AlthiusDesktopOverlay;
  label: ReactNode;
  testId: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void overlay.isOpen().then((value) => {
      if (active) setOpen(value);
    });
    const stop = overlay.onChanged(setOpen);
    return () => {
      active = false;
      stop();
    };
  }, [overlay]);
  return (
    <SettingsRow
      label={
        <Label htmlFor={id} className="text-[14px] font-normal text-foreground">
          {label}
        </Label>
      }
      control={
        <Switch
          id={id}
          data-testid={testId}
          checked={open}
          onCheckedChange={(checked) => {
            setOpen(checked);
            void overlay.setOpen(checked).then(setOpen);
          }}
        />
      }
    />
  );
}

/** The desktop agent dock and dynamic island switches; absent in a browser and on older releases. */
export function DesktopOverlaySettings() {
  const desktop = desktopBridge();
  return (
    <>
      {desktop?.agentDock ? (
        <OverlaySwitch
          overlay={desktop.agentDock}
          label={<Trans>Agent dock</Trans>}
          testId="agent-dock-toggle"
        />
      ) : null}
      {desktop?.agentIsland ? (
        <OverlaySwitch
          overlay={desktop.agentIsland}
          label={<Trans>Dynamic island</Trans>}
          testId="agent-island-toggle"
        />
      ) : null}
    </>
  );
}
