import { cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { ShellModuleId } from "../../lib/shell-modules";
import { SHELL_MODULES } from "../../lib/shell-modules";
import { MODULE_ICONS } from "./module-icons";

/** The work modules, one row each, pinned under the bot roster. Collapsed to icons, every row keeps its name for screen readers. */
export function ModuleMenu({
  active,
  mini,
  onSelect,
}: {
  active: ShellModuleId | null;
  mini: boolean;
  onSelect: (id: ShellModuleId) => void;
}) {
  const { t } = useLingui();
  const labels: Record<ShellModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    approvals: t`Approvals`,
  };
  return (
    <nav
      aria-label={t`Modules`}
      className="flex flex-col gap-0.5 border-t border-sidebar-border px-2.5 pt-2 pb-2"
    >
      {SHELL_MODULES.map(({ id }) => {
        const Icon = MODULE_ICONS[id];
        const selected = id === active;
        return (
          <button
            key={id}
            type="button"
            aria-label={labels[id]}
            aria-current={selected ? "page" : undefined}
            title={mini ? labels[id] : undefined}
            onClick={() => onSelect(id)}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              mini && "justify-center px-0",
              selected && "bg-sidebar-accent text-sidebar-accent-foreground",
            )}
          >
            <Icon
              size={20}
              weight={selected ? "fill" : "regular"}
              aria-hidden="true"
              className="shrink-0"
            />
            {mini ? null : <span className="truncate">{labels[id]}</span>}
          </button>
        );
      })}
    </nav>
  );
}
