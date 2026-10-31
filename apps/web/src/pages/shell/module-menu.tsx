import { useLingui } from "@lingui/react/macro";
import { cn } from "@rakazo/ui-web";
import type { LucideIcon } from "lucide-react";
import { Bot, Building2, Plug, Radar, Send, Settings, ShieldCheck } from "lucide-react";
import type { ShellModuleId } from "../../lib/shell-modules";
import { SHELL_MODULES } from "../../lib/shell-modules";

const ICONS: Record<ShellModuleId, LucideIcon> = {
  accounts: Building2,
  sequences: Send,
  agents: Bot,
  signals: Radar,
  approvals: ShieldCheck,
  connections: Plug,
  settings: Settings,
};

/** The Althius modules, one row each. Collapsed to icons, every row keeps its name for screen readers. */
export function ModuleMenu({
  active,
  mini,
  onSelect,
}: {
  active: ShellModuleId;
  mini: boolean;
  onSelect: (id: ShellModuleId) => void;
}) {
  const { t } = useLingui();
  const labels: Record<ShellModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    sequences: t`Sequences`,
    agents: t`Agents`,
    signals: t`Signals`,
    approvals: t`Approvals`,
    connections: t`Connections`,
    settings: t`Settings`,
  };
  return (
    <nav aria-label={t`Modules`} className="flex flex-col gap-0.5 px-2.5 pb-2">
      {SHELL_MODULES.map(({ id }) => {
        const Icon = ICONS[id];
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
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
            {mini ? null : <span className="truncate">{labels[id]}</span>}
          </button>
        );
      })}
    </nav>
  );
}
