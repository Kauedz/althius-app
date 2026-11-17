import type { SequenceSchedule } from "@althius/contracts";
import { NIGHT_BLOCK, SEND_DAYS } from "@althius/contracts";
import { Button, cn, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CalendarClock, ChevronDown } from "lucide-react";
import { useState } from "react";

/** The zones offered; the one a sequence already has is always among them. */
const TIME_ZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Fortaleza",
  "Europe/Lisbon",
  "America/New_York",
  "UTC",
];

const zoneName = (zone: string) => (zone.split("/")[1] ?? zone).replaceAll("_", " ");

/** The short name of an ISO weekday in the browser's language (Monday is 1). */
const weekdayName = (day: number) =>
  new Date(Date.UTC(2024, 0, day)).toLocaleDateString(undefined, {
    weekday: "short",
    timeZone: "UTC",
  });

const sameDays = (a: number[], b: number[]) =>
  a.length === b.length && a.every((d, i) => d === b[i]);

/**
 * When the sequence may send: the days and hours in its time zone, how many a day and the pause between sends. It can
 * change while the sequence has not ended. Once it has, it is only shown.
 */
export function SequenceScheduleCard({
  schedule,
  editable,
  defaultOpen = true,
  onSave,
}: {
  schedule: SequenceSchedule;
  editable: boolean;
  defaultOpen?: boolean;
  onSave: (schedule: SequenceSchedule) => Promise<void>;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState(schedule);
  const [open, setOpen] = useState(defaultOpen);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const change = (patch: Partial<SequenceSchedule>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFailed(false);
  };
  const changed =
    draft.timezone !== schedule.timezone ||
    !sameDays(draft.days, schedule.days) ||
    draft.windowStart !== schedule.windowStart ||
    draft.windowEnd !== schedule.windowEnd ||
    draft.sendOnHolidays !== schedule.sendOnHolidays ||
    draft.dailyLimit !== schedule.dailyLimit ||
    draft.intervalMinutes !== schedule.intervalMinutes;
  const valid =
    draft.days.length > 0 &&
    draft.windowStart < draft.windowEnd &&
    draft.windowStart >= NIGHT_BLOCK.end &&
    draft.windowEnd <= NIGHT_BLOCK.start &&
    draft.dailyLimit >= 1 &&
    draft.intervalMinutes >= 0;
  const zones = TIME_ZONES.includes(draft.timezone) ? TIME_ZONES : [draft.timezone, ...TIME_ZONES];

  const summary = (
    <span className="truncate text-xs text-muted-foreground">
      {schedule.days.map((day) => weekdayName(day)).join(", ")}
      {" · "}
      {schedule.windowStart}–{schedule.windowEnd}
      {" · "}
      {zoneName(schedule.timezone)}
      {" · "}
      {t`${schedule.dailyLimit}/day`}
      {" · "}
      {t`${schedule.intervalMinutes} min`}
    </span>
  );

  if (!editable) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
        {summary}
      </div>
    );
  }

  async function save() {
    if (!changed || !valid || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave({ ...draft, days: [...draft.days].sort((a, b) => a - b) });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const number = (value: string) => Math.max(0, Math.trunc(Number(value) || 0));
  return (
    <div
      data-open={open ? "true" : "false"}
      className="t-acc overflow-hidden rounded-xl border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="shrink-0 text-xs font-medium text-foreground">
            <Trans>Schedule</Trans>
          </span>
          {summary}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span>{open ? <Trans>Hide</Trans> : <Trans>Edit</Trans>}</span>
          <span className="t-acc-chevron">
            <ChevronDown className="size-4" aria-hidden="true" />
          </span>
        </span>
      </button>
      <div className="t-acc-panel">
        <div className="t-acc-panel-inner">
          <div className="flex flex-col gap-3 border-t border-border p-4">
            <div className="flex flex-wrap items-center gap-2">
              {SEND_DAYS.map((day) => {
                const on = draft.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      change({
                        days: on ? draft.days.filter((d) => d !== day) : [...draft.days, day],
                      })
                    }
                    className={cn(
                      "h-7 min-w-10 rounded-md border px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      on
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {weekdayName(day)}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <Input
                aria-label={t`From`}
                type="time"
                min={NIGHT_BLOCK.end}
                max={NIGHT_BLOCK.start}
                value={draft.windowStart}
                onChange={(event) => change({ windowStart: event.target.value })}
                className="w-28"
              />
              <Input
                aria-label={t`Until`}
                type="time"
                min={NIGHT_BLOCK.end}
                max={NIGHT_BLOCK.start}
                value={draft.windowEnd}
                onChange={(event) => change({ windowEnd: event.target.value })}
                className="w-28"
              />
              <button
                type="button"
                aria-pressed={draft.sendOnHolidays}
                onClick={() => change({ sendOnHolidays: !draft.sendOnHolidays })}
                className={cn(
                  "h-7 rounded-md border px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  draft.sendOnHolidays
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <Trans>Send on holidays</Trans>
              </button>
              <NativeSelect
                aria-label={t`Time zone`}
                value={draft.timezone}
                onChange={(event) => change({ timezone: event.target.value })}
              >
                {zones.map((zone) => (
                  <NativeSelectOption key={zone} value={zone}>
                    {zoneName(zone)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <Input
                aria-label={t`Daily limit`}
                type="number"
                min={1}
                max={500}
                value={draft.dailyLimit}
                onChange={(event) => change({ dailyLimit: number(event.target.value) })}
                className="w-24"
              />
              <span>
                <Trans>per day</Trans>
              </span>
              <Input
                aria-label={t`Minutes between sends`}
                type="number"
                min={0}
                max={1440}
                value={draft.intervalMinutes}
                onChange={(event) => change({ intervalMinutes: number(event.target.value) })}
                className="w-24"
              />
              <span>
                <Trans>min between sends</Trans>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!changed || !valid || saving} onClick={() => void save()}>
                <Trans>Save schedule</Trans>
              </Button>
              {failed ? (
                <p role="alert" className="text-[13px] text-destructive">
                  <Trans>Couldn't save. Try again.</Trans>
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
