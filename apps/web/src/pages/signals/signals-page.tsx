import { Trans, useLingui } from "@lingui/react/macro";
import type { SignalType } from "@rakazo/core/signal-catalog";
import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES } from "@rakazo/core/signal-catalog";
import { Button, buttonVariants, cn, NativeSelect, NativeSelectOption } from "@rakazo/ui-web";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { SignalMonitor, SignalScheduleId } from "../../lib/signals/use-signal-monitors";
import { SIGNAL_SCHEDULES, useSignalMonitors } from "../../lib/signals/use-signal-monitors";

type Bot = { id: string; name: string };

function useScheduleLabels(): Record<SignalScheduleId, string> {
  const { t } = useLingui();
  return { "business-days": t`Every business day`, weekly: t`Every week` };
}

/** What the bot is asked to do each time the monitor runs. */
function useMonitorPrompt() {
  const { t } = useLingui();
  return (type: SignalType) =>
    [
      t`Monitor this buying signal for the accounts in my account list: ${type.name}. ${type.description}`,
      t`Go through the accounts with account_list, check whether the signal happened since the last run, and record each new one with signal_add (accountId, a short phrase, the source). Skip what is already recorded, and tell me how many you recorded.`,
    ].join("\n\n");
}

function CatalogCard({
  type,
  bots,
  monitored,
  onAdd,
}: {
  type: SignalType;
  bots: Bot[];
  monitored: boolean;
  onAdd: (botId: string, type: SignalType, schedule: SignalScheduleId) => Promise<void>;
}) {
  const { t } = useLingui();
  const scheduleLabels = useScheduleLabels();
  const [open, setOpen] = useState(false);
  const [botId, setBotId] = useState("");
  const [schedule, setSchedule] = useState<SignalScheduleId>("business-days");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;

  async function add() {
    if (!chosen || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAdd(chosen, type, schedule);
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      aria-label={type.name}
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3.5"
    >
      <h4 className="text-sm font-medium">{type.name}</h4>
      <p className="text-xs text-muted-foreground">{type.description}</p>
      {monitored ? (
        <p className="text-xs text-muted-foreground">
          <Trans>Monitoring</Trans>
        </p>
      ) : chosen && !open ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            aria-label={t`Monitor ${type.name}`}
            onClick={() => setOpen(true)}
          >
            <Trans>Monitor</Trans>
          </Button>
        </div>
      ) : null}
      {open ? (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label={t`Schedule`}
            value={schedule}
            onChange={(event) => setSchedule(event.target.value as SignalScheduleId)}
          >
            {SIGNAL_SCHEDULES.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {scheduleLabels[item.id]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {bots.length > 1 ? (
            <NativeSelect
              aria-label={t`Bot`}
              value={chosen}
              onChange={(event) => setBotId(event.target.value)}
            >
              {bots.map((bot) => (
                <NativeSelectOption key={bot.id} value={bot.id}>
                  {bot.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}
          <Button size="sm" disabled={busy} onClick={() => void add()}>
            <Trans>Add</Trans>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            <Trans>Cancel</Trans>
          </Button>
          {failed ? (
            <p role="alert" className="w-full text-[13px] text-destructive">
              <Trans>Couldn't do it. Try again.</Trans>
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function MySignals({
  monitors,
  onToggle,
}: {
  monitors: SignalMonitor[];
  onToggle: (routineId: string, active: boolean) => Promise<void>;
}) {
  return (
    <section id="my-signals" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">
        <Trans>My signals</Trans>
      </h2>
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
                    ? ` · ${new Date(monitor.nextRunAt).toLocaleDateString()}`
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

/** The signals the bots can watch for, and the ones they already do. */
export function SignalsPage() {
  const { t } = useLingui();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const monitorPrompt = useMonitorPrompt();
  const [niche, setNiche] = useState("");
  const types = SIGNAL_TYPES.filter((type) => !niche || type.nicheIds.includes(niche));
  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-auto px-6 pb-6">
      <MySignals monitors={monitors} onToggle={setActive} />
      <section id="catalog" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-medium">
            <Trans>Catalog</Trans>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label={t`Niche`}
              value={niche}
              onChange={(event) => setNiche(event.target.value)}
            >
              <NativeSelectOption value="">{t`All niches`}</NativeSelectOption>
              {SIGNAL_NICHES.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {bots[0] ? (
              <Link
                to={`/app/${bots[0].id}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Trans>Describe a signal</Trans>
              </Link>
            ) : null}
          </div>
        </div>
        {SIGNAL_FAMILIES.map((family) => {
          const inFamily = types.filter((type) => type.familyId === family.id);
          if (inFamily.length === 0) return null;
          return (
            <div key={family.id} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-muted-foreground">{family.name}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {inFamily.map((type) => (
                  <CatalogCard
                    key={type.id}
                    type={type}
                    bots={bots}
                    monitored={monitoredNames.has(type.name)}
                    onAdd={(botId, selected, schedule) =>
                      add({
                        botId,
                        name: selected.name,
                        prompt: monitorPrompt(selected),
                        schedule,
                      })
                    }
                  />
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
