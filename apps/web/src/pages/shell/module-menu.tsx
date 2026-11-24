import { cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useSyncExternalStore } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { SubtleNumber } from "../../components/SubtleNumber";
import { isAnyMarketingEnabled, subscribeMarketingFlags } from "../../lib/bootstrap";
import type { ShellModuleId } from "../../lib/shell-modules";
import { visibleShellModules } from "../../lib/shell-modules";
import { MODULE_ICONS } from "./module-icons";

type ModuleMenuProps = {
  active: ShellModuleId | null;
  onSelect: (id: ShellModuleId) => void;
  /** How many things wait on the person in a module: shown as a count on its row. */
  waiting?: Partial<Record<ShellModuleId, number>>;
};

export function useModuleLabels(): Record<ShellModuleId, string> {
  const { t } = useLingui();
  return {
    accounts: t`Accounts and Contacts`,
    memory: t`Memory`,
    hub: t`Hub`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    marketing: t`Marketing`,
    approvals: t`Approvals`,
  };
}

export function useVisibleModules() {
  const marketingEnabled = useSyncExternalStore(
    subscribeMarketingFlags,
    isAnyMarketingEnabled,
    () => false,
  );
  return visibleShellModules(marketingEnabled);
}

const MAX_BADGE = 99;

/**
 * The work modules as 40px icons at the top of the 64px rail (Grok Bot style), used while the nav
 * panel is closed. Each icon names its module in a tooltip; the active one gets the pink edge mark.
 */
export function RailModuleMenu({ active, onSelect, waiting = {} }: ModuleMenuProps) {
  const { t } = useLingui();
  const labels = useModuleLabels();
  const modules = useVisibleModules();
  return (
    <nav
      aria-label={t`Modules`}
      data-testid="rail-modules"
      className="flex w-full flex-col items-center gap-1 px-1.5 pb-1"
    >
      {modules.map(({ id }) => {
        const Icon = MODULE_ICONS[id];
        const selected = id === active;
        const count = waiting[id] ?? 0;
        return (
          <IconTooltip key={id} side="inline-end" label={labels[id]}>
            <button
              type="button"
              aria-label={count > 0 ? `${labels[id]} (${count})` : labels[id]}
              aria-current={selected ? "page" : undefined}
              data-testid={`rail-module-${id}`}
              onClick={() => onSelect(id)}
              className={cn(
                "t-rail-lift app-no-drag focus-brand relative grid size-10 place-items-center rounded-xl text-muted-foreground transition-colors duration-150 ease-out hover:bg-foreground/[0.06] hover:text-foreground active:bg-foreground/[0.08] motion-reduce:transition-none",
                selected && "bg-foreground/[0.07] text-foreground",
              )}
            >
              {selected ? (
                <span
                  aria-hidden="true"
                  className="absolute -start-1.5 top-2.5 bottom-2.5 w-[3px] rounded-e-full bg-primary"
                />
              ) : null}
              <Icon size={20} weight="regular" aria-hidden="true" />
              {count > 0 ? (
                <span
                  aria-hidden="true"
                  data-module-waiting
                  className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-medium leading-none text-primary-foreground tabular-nums ring-2 ring-sidebar"
                >
                  {count > MAX_BADGE ? `${MAX_BADGE}+` : count}
                </span>
              ) : null}
            </button>
          </IconTooltip>
        );
      })}
    </nav>
  );
}

/** The work modules, one row each, pinned under the bot roster. Collapsed to icons, every row keeps its name for screen readers. */
export function ModuleMenu({
  active,
  mini,
  onSelect,
  waiting = {},
}: ModuleMenuProps & { mini: boolean }) {
  const { t } = useLingui();
  const modules = useVisibleModules();
  const labels = useModuleLabels();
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
              // OpenMausBot SidebarFooterNav NavRow: rounded-xl, 14px medium label, raised when current.
              "focus-brand relative flex min-h-9 items-center gap-3 rounded-xl px-3 py-1.5 text-[14px] leading-5 font-medium text-foreground/80 transition-colors duration-[120ms] hover:bg-foreground/[0.05] hover:text-foreground motion-reduce:transition-none",
              mini && "justify-center px-0",
              selected && "bg-foreground/[0.07] text-foreground",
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
