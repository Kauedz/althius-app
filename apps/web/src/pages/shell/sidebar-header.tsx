import { AlthiusLogo, Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Bell, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { desktopBridge } from "../../lib/desktop";
import { WindowChrome } from "../WindowChrome";
import { isCreateMenuHotkey } from "./command-palette-hotkey";

/**
 * Whether the create menu is open, opened by Cmd/Ctrl-N. The shell holds it from its first render,
 * so the shortcut is not lost while the sidebar is still waiting for its first data.
 */
export function useCreateMenu() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!isCreateMenuHotkey(event)) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [open, setOpen] as const;
}

export function SidebarHeader({
  mini = false,
  activityMode,
  toggleActivityMode,
  searchOpen = false,
  onSearch,
  setBotsSidebarCollapsedPref,
  hideSearch = false,
}: {
  mini?: boolean;
  activityMode: boolean;
  toggleActivityMode: () => void;
  searchOpen?: boolean;
  onSearch?: () => void;
  setBotsSidebarCollapsedPref: (collapsed: boolean) => void;
  /** The wide panel already shows a search field, so its header has no search button. */
  hideSearch?: boolean;
}) {
  const { t } = useLingui();
  const hasWindowChrome = Boolean(desktopBridge());
  const toggleLabel = mini ? t`Show bots` : t`Minimize bots`;

  return (
    <div className="app-drag flex h-12 shrink-0 items-center justify-between px-3">
      <div className="flex min-w-0 items-center gap-3">
        {hasWindowChrome ? <WindowChrome /> : null}
        {mini ? null : <AlthiusLogo className="h-[18px] w-auto ps-1 text-sidebar-foreground" />}
      </div>
      <div className="flex items-center gap-1">
        {onSearch && !hideSearch ? (
          <IconTooltip label={t`Search`}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t`Search`}
              aria-pressed={searchOpen}
              data-testid="sidebar-search-trigger"
              onClick={onSearch}
              className="app-no-drag size-8 rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <Search size={16} strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
        <IconTooltip label={t`Activity`}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Activity`}
            aria-pressed={activityMode}
            data-activity-mode={activityMode ? "on" : "off"}
            onClick={toggleActivityMode}
            className={`app-no-drag size-8 rounded-lg ${
              activityMode
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            }`}
          >
            <Bell
              size={16}
              strokeWidth={1.7}
              fill={activityMode ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </Button>
        </IconTooltip>
        <IconTooltip label={toggleLabel}>
          <Button
            variant="ghost"
            size="icon"
            className="app-no-drag hidden size-8 rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground md:inline-flex"
            aria-label={toggleLabel}
            data-testid={mini ? "restore-bots-sidebar" : "minimize-bots-sidebar"}
            onClick={() => setBotsSidebarCollapsedPref(!mini)}
          >
            {mini ? (
              <PanelLeftOpen size={16} strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={16} strokeWidth={1.7} aria-hidden="true" />
            )}
          </Button>
        </IconTooltip>
      </div>
    </div>
  );
}
