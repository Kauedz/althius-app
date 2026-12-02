import type { CustomSignalDefinition } from "@althius/contracts";
import { formatCron } from "@althius/core";
import { Badge, Button, buttonVariants, CountUp } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Lightning, Pause, Play } from "@phosphor-icons/react";
import { Network, Plus, Trash2, Zap } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../../components/list-toolbar";
import { cronLabels } from "../../lib/cron";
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
 * Active signal monitors and user-defined custom signals: each can run now, pause/resume,
 * or open directly as a visual automation in `/app/automacoes`.
 */
export function MySignals({
  monitors,
  customSignals = [],
  hotAccounts,
  activeSequences,
  onToggle,
  onRunNow,
  onCreateCustomSignal,
  onToggleCustomSignal,
  onDeleteCustomSignal,
  onOpenCustomSignalAutomation,
  automationsHref,
}: {
  monitors: SignalMonitor[];
  customSignals?: CustomSignalDefinition[];
  hotAccounts: number;
  activeSequences: number;
  onToggle: (routineId: string, active: boolean) => Promise<void>;
  onRunNow?: ((routineId: string) => Promise<void>) | undefined;
  onCreateCustomSignal?: (() => void) | undefined;
  onToggleCustomSignal?: ((id: string, active: boolean) => Promise<void>) | undefined;
  onDeleteCustomSignal?: ((id: string) => Promise<void>) | undefined;
  onOpenCustomSignalAutomation?: ((signal: CustomSignalDefinition) => Promise<void>) | undefined;
  /** Where the automations screen is, when this workspace has one. */
  automationsHref?: string | undefined;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale || "pt-BR";
  const [expanded, setExpanded] = useState(false);
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const activeCustomCount = customSignals.filter((signal) => signal.active).length;
  // A count of zero tells nothing, so only the counts that are something are shown.
  const stats = [
    {
      label: t`Active signals`,
      value: monitors.filter((monitor) => monitor.active).length + activeCustomCount,
    },
    { label: t`Hot accounts`, value: hotAccounts },
    { label: t`Sequences`, value: activeSequences },
  ].filter((stat) => stat.value > 0);
  const sorted = [...monitors].sort((a, b) => Number(b.active) - Number(a.active));
  const visible = expanded ? sorted : sorted.slice(0, COLLAPSED);

  async function runNow(routineId: string) {
    if (!onRunNow || started.has(routineId)) return;
    setStarted((current) => new Set(current).add(routineId));
    try {
      await onRunNow(routineId);
    } finally {
      window.setTimeout(
        () =>
          setStarted((current) => {
            const next = new Set(current);
            next.delete(routineId);
            return next;
          }),
        4000,
      );
    }
  }

  const totalCount = monitors.length + customSignals.length;

  return (
    <section id="my-signals" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-light ">
          <Trans>My signals</Trans>
        </h2>
        <div className="flex flex-wrap items-center gap-2.5">
          {onCreateCustomSignal ? (
            <Button
              type="button"
              size="sm"
              data-testid="signals-create-custom"
              onClick={onCreateCustomSignal}
              className="gap-1.5 rounded-full"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <Trans>Create custom signal</Trans>
            </Button>
          ) : null}
          {automationsHref ? (
            <Link
              to={automationsHref}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Trans>Open automations</Trans>
            </Link>
          ) : null}
          {stats.length > 0 ? (
            <dl
              className="ui-card flex flex-wrap divide-x divide-border/60 p-0"
              data-testid="signals-kpis"
            >
              {stats.map((stat) => (
                <Stat key={stat.label} label={stat.label} value={stat.value} />
              ))}
            </dl>
          ) : null}
        </div>
      </div>

      {totalCount === 0 ? (
        <EmptyState
          hand
          align="start"
          className="py-4"
          icon={<Zap aria-hidden="true" />}
          title={<Trans>No signals monitored yet</Trans>}
        />
      ) : (
        <>
          <ul data-testid="active-signals" className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {customSignals.map((signal) => (
              <li
                key={`custom-${signal.id}`}
                data-testid={`custom-signal-${signal.id}`}
                className={`flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-card py-2.5 ps-3.5 pe-2 ${
                  signal.active ? "" : "opacity-60"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${signal.active ? "bg-success" : "bg-muted-foreground/50"}`}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium">{signal.name}</span>
                    <Badge
                      variant="secondary"
                      className="h-4 shrink-0 px-1.5 text-[10px] font-normal"
                    >
                      <Trans>Custom</Trans>
                    </Badge>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[
                      signal.sources.join(", "),
                      signal.scheduleCron
                        ? formatCron(signal.scheduleCron, cronLabels(locale))
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {onOpenCustomSignalAutomation ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 rounded-lg"
                    aria-label={t`Open ${signal.name} as automation`}
                    title={t`Open as Automation`}
                    onClick={() => void onOpenCustomSignalAutomation(signal)}
                  >
                    <Network className="size-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
                {onToggleCustomSignal ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 rounded-lg"
                    aria-label={signal.active ? t`Pause ${signal.name}` : t`Resume ${signal.name}`}
                    title={signal.active ? t`Pause` : t`Resume`}
                    onClick={() => void onToggleCustomSignal(signal.id, !signal.active)}
                  >
                    {signal.active ? (
                      <Pause aria-hidden="true" weight="light" />
                    ) : (
                      <Play aria-hidden="true" weight="light" />
                    )}
                  </Button>
                ) : null}
                {onDeleteCustomSignal ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 rounded-lg text-muted-foreground hover:text-destructive"
                    aria-label={t`Delete ${signal.name}`}
                    title={t`Delete`}
                    onClick={() => void onDeleteCustomSignal(signal.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            ))}
            {visible.map((monitor) => (
              <li
                key={monitor.routineId}
                className={`flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-card py-2.5 ps-3.5 pe-2 ${
                  monitor.active ? "" : "opacity-60"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${monitor.active ? "bg-success" : "bg-muted-foreground/50"}`}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px]">{monitor.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[
                      monitor.botName,
                      monitor.cron ? formatCron(monitor.cron, cronLabels(locale)) : null,
                      monitor.active && monitor.nextRunAt
                        ? t`Next ${formatSignalDate(monitor.nextRunAt, locale)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {onRunNow ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 rounded-lg"
                    aria-label={t`Run ${monitor.name} now`}
                    title={t`Run now`}
                    disabled={started.has(monitor.routineId)}
                    onClick={() => void runNow(monitor.routineId)}
                  >
                    <Lightning aria-hidden="true" weight="light" />
                  </Button>
                ) : null}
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
