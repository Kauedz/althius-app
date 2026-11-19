import { cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useSyncExternalStore } from "react";
import { SubtleNumber } from "../../components/SubtleNumber";
import { isAnyMarketingEnabled, subscribeMarketingFlags } from "../../lib/bootstrap";
import type { ShellModuleId } from "../../lib/shell-modules";
import { visibleShellModules } from "../../lib/shell-modules";
import { MODULE_ICONS } from "./module-icons";

/** The work modules, one row each, pinned under the bot roster. Collapsed to icons, every row keeps its name for screen readers. */
export function ModuleMenu({
  active,
  mini,
  onSelect,
  waiting = {},
}: {
  active: ShellModuleId | null;
  mini: boolean;
  onSelect: (id: ShellModuleId) => void;
  /** How many things wait on the person in a module: shown as a count on its row. */
  waiting?: Partial<Record<ShellModuleId, number>>;
}) {
  const { t } = useLingui();
  const marketingEnabled = useSyncExternalStore(
    subscribeMarketingFlags,
    isAnyMarketingEnabled,
    () => false,
  );
  const modules = visibleShellModules(marketingEnabled);
  const labels: Record<ShellModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    marketing: t`Marketing`,
    approvals: t`Approvals`,
  };
  return (
    <nav aria-label={t`Modules`} className="flex flex-col gap-0.5 px-2 pt-1 pb-2">
      {modules.map(({ id }) => {
        const Icon = MODULE_ICONS[id];
        const selected = id === active;
        const count = waiting[id] ?? 0;
        return (
          <button
            key={id}
            type="button"
            aria-label={count > 0 ? `${labels[id]} (${count})` : labels[id]}
            aria-current={selected ? "page" : undefined}
            title={mini ? labels[id] : undefined}
            onClick={() => onSelect(id)}
            className={cn(
              "focus-brand relative flex min-h-9 items-center gap-3 rounded-lg px-3 py-1.5 text-[14px] font-normal text-foreground/80 transition-colors hover:bg-foreground/[0.04] hover:text-foreground",
              mini && "justify-center px-0",
              selected && "bg-raised text-foreground",
            )}
          >
            {selected && !mini ? (
              <span
                aria-hidden="true"
                className="absolute start-0 top-2 bottom-2 w-[3px] rounded-e-full bg-primary"
              />
            ) : null}
            <span className="relative shrink-0">
              <Icon size={18} weight="regular" aria-hidden="true" />
              {mini && count > 0 ? (
                <span
                  aria-hidden="true"
                  data-module-waiting
                  className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-unread ring-2 ring-sidebar"
                />
              ) : null}
            </span>
            {mini ? null : <span className="truncate">{labels[id]}</span>}
            {!mini && count > 0 ? (
              <span
                aria-hidden="true"
                className="ms-auto inline-flex items-center text-[12px] font-normal text-muted-foreground tabular-nums"
              >
                <span data-module-waiting className="sr-only">
                  {count}
                </span>
                <SubtleNumber value={count} />
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
