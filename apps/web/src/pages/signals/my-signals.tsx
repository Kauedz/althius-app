import { Button, CountUp } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Pause, Play } from "@phosphor-icons/react";
import { Zap } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/list-toolbar";
import type { SignalMonitor } from "../../lib/signals/use-signal-monitors";
import { formatSignalDate } from "../accounts/account-signals";

/** How many active-signal chips show before "Ver todos". */
const COLLAPSED = 8;

/** One number in the compact KPI strip, kept as a dt/dd pair for screen readers. */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 px-4 py-2.5">
      <dd className="font-heading text-[24px] leading-none font-light tabular-nums">
        <CountUp to={value} trigger="load" />
      </dd>
      <dt className="truncate text-[12.5px] text-muted-foreground">{label}</dt>
    </div>
  );
}

/**
 * The workspace's signals in little room, so the catalog stays near the top even with 20+ monitors:
 * one strip of KPIs, then the monitors as compact chips in a horizontal row (each pauses or resumes),
 * with "Ver todos" opening them as a wrapped grid.
 */
export function MySignals({
  monitors,
  hotAccounts,
  activeSequences,
  onToggle,
}: {
  monitors: SignalMonitor[];
  hotAccounts: number;
  activeSequences: number;
  onToggle: (routineId: string, active: boolean) => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const [expanded, setExpanded] = useState(false);
  const sorted = [...monitors].sort((a, b) => Number(b.active) - Number(a.active));
  const visible = expanded ? sorted : sorted.slice(0, COLLAPSED);
  return (
    <section id="my-signals" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-light tracking-wide uppercase">
          <Trans>My signals</Trans>
        </h2>
        <dl
          className="ui-card flex flex-wrap divide-x divide-border/60 p-0"
          data-testid="signals-kpis"
        >
          <Stat
            label={t`Active signals`}
            value={monitors.filter((monitor) => monitor.active).length}
          />
          <Stat label={t`Hot accounts`} value={hotAccounts} />
          <Stat label={t`Sequences`} value={activeSequences} />
        </dl>
      </div>
      {monitors.length === 0 ? (
        <EmptyState
          hand
          align="start"
          className="py-4"
          icon={<Zap aria-hidden="true" />}
          title={<Trans>No signals monitored yet</Trans>}
        />
      ) : (
        <>
          <ul
            data-testid="active-signals"
            className={
              expanded
                ? "grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
                : "rk-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
            }
          >
            {visible.map((monitor) => (
              <li
                key={monitor.routineId}
                className={`flex min-w-0 shrink-0 items-center gap-2 rounded-xl border border-border/70 bg-card py-1.5 ps-3 pe-1.5 text-[13px] ${
                  expanded ? "" : "max-w-72"
                } ${monitor.active ? "" : "opacity-60"}`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${monitor.active ? "bg-success" : "bg-muted-foreground/50"}`}
                />
                <span className="min-w-0 flex-1 truncate">
                  {monitor.name}
                  <span className="text-muted-foreground">
                    {" · "}
                    {monitor.botName}
                    {monitor.active && monitor.nextRunAt
                      ? ` · ${formatSignalDate(monitor.nextRunAt, i18n?.locale)}`
                      : ""}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 rounded-lg"
                  aria-label={monitor.active ? t`Pause ${monitor.name}` : t`Resume ${monitor.name}`}
                  title={monitor.active ? t`Pause` : t`Resume`}
                  onClick={() => void onToggle(monitor.routineId, !monitor.active)}
                >
                  {monitor.active ? (
                    <Pause aria-hidden="true" weight="light" />
                  ) : (
                    <Play aria-hidden="true" weight="light" />
                  )}
                </Button>
              </li>
            ))}
          </ul>
          {sorted.length > COLLAPSED || expanded ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start rounded-full"
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? <Trans>Show less</Trans> : t`See all (${sorted.length})`}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
