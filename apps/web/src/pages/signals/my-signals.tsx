import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { SignalMonitor } from "../../lib/signals/use-signal-monitors";
import { formatSignalDate } from "../accounts/account-signals";

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-5">
      <dt className="text-label tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="text-4xl font-light tabular-nums">{value}</dd>
    </div>
  );
}

/** The workspace's signal numbers and the monitors that produce them, each one with a way to pause or resume. */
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
  return (
    <section id="my-signals" className="flex flex-col gap-3">
      <h2 className="text-lg font-light tracking-wide uppercase">
        <Trans>My signals</Trans>
      </h2>
      <dl className="grid gap-3 md:grid-cols-3">
        <Tile
          label={t`Active signals`}
          value={monitors.filter((monitor) => monitor.active).length}
        />
        <Tile label={t`Hot accounts`} value={hotAccounts} />
        <Tile label={t`Sequences`} value={activeSequences} />
      </dl>
      {monitors.length === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>No signals monitored yet</Trans>
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {monitors.map((monitor) => (
            <li
              key={monitor.routineId}
              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate">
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
                variant="outline"
                size="sm"
                onClick={() => void onToggle(monitor.routineId, !monitor.active)}
              >
                {monitor.active ? <Trans>Pause</Trans> : <Trans>Resume</Trans>}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
