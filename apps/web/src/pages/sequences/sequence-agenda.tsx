import type { Sequence, SequenceStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronDown, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChannelMark } from "./channel-mark";
import { useChannelLabels } from "./sequence-labels";
import { clock, dayKey, useWaitReason } from "./sequence-times";

const DAY_MS = 86_400_000;

type Entry = { sequence: Sequence; step: SequenceStep };

/** What the sender will send next across the running sequences, in the order it goes out, then what is held back. */
export function pendingEntries(sequences: Sequence[]): Entry[] {
  const entries = sequences
    .filter((sequence) => sequence.status === "active")
    .flatMap((sequence) =>
      sequence.steps
        .filter((step) => step.status === "pending" && (step.scheduledAt || step.waitReason))
        .map((step) => ({ sequence, step })),
    );
  const timeOf = (entry: Entry) =>
    entry.step.scheduledAt ? new Date(entry.step.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
  return entries.sort((a, b) => timeOf(a) - timeOf(b));
}

/** Calendar days are `YYYY-MM-DD` keys; arithmetic on them runs in UTC so no time zone can shift a day. */
const keyToMs = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};
const msToKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const mondayOf = (key: string) => {
  const ms = keyToMs(key);
  return msToKey(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS);
};
const weekOf = (monday: string) =>
  Array.from({ length: 7 }, (_, index) => msToKey(keyToMs(monday) + index * DAY_MS));

const weekdayName = (key: string) =>
  new Date(keyToMs(key)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
const dayMonth = (key: string) =>
  new Date(keyToMs(key)).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const entryDay = (entry: Entry) =>
  entry.step.scheduledAt
    ? dayKey(new Date(entry.step.scheduledAt), entry.sequence.schedule.timezone)
    : null;

/** One planned send as a small card of the calendar: its time, the sequence, the step, and what holds it back. */
function SendCard({ entry, index }: { entry: Entry; index: number }) {
  const channels = useChannelLabels();
  const reasonOf = useWaitReason();
  const reason = reasonOf(entry.step);
  const at = entry.step.scheduledAt
    ? clock(new Date(entry.step.scheduledAt), entry.sequence.schedule.timezone)
    : null;
  return (
    <li style={{ "--stagger-index": index } as CSSProperties} className="rb-stagger-item">
      <Link
        to={`/app/sequencias/${entry.sequence.id}`}
        className="flex flex-col gap-1 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-muted-foreground tabular-nums">
          <ChannelMark channel={entry.step.channel} size={12} />
          {at ? <span>{at}</span> : null}
        </span>
        <span className="line-clamp-2 text-xs font-semibold text-foreground">
          {entry.sequence.name}
        </span>
        <span className="truncate text-[10px] text-muted-foreground">
          {entry.step.order}. {entry.step.title} · {channels[entry.step.channel]}
        </span>
        {reason ? <span className="text-[10px] text-warning">{reason}</span> : null}
      </Link>
    </li>
  );
}

/**
 * Upcoming sends of the running sequences as a week calendar, modeled on the square-ui calendar: a column per day with
 * a card per send, days with nothing hatched, and the sends still waiting for a time listed below.
 */
export function SequenceAgenda({ sequences }: { sequences: Sequence[] }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [chosenWeek, setChosenWeek] = useState<string | null>(null);
  const entries = pendingEntries(sequences);
  if (entries.length === 0) return null;

  const planned = entries.filter((entry) => entry.step.scheduledAt);
  const held = entries.filter((entry) => !entry.step.scheduledAt);
  const firstDay = planned[0] ? entryDay(planned[0]) : null;
  const lastDay = planned.length > 0 ? entryDay(planned[planned.length - 1] as Entry) : null;
  const firstWeek = firstDay ? mondayOf(firstDay) : null;
  const lastWeek = lastDay ? mondayOf(lastDay) : null;
  const week =
    firstWeek && lastWeek
      ? chosenWeek && chosenWeek >= firstWeek && chosenWeek <= lastWeek
        ? chosenWeek
        : firstWeek
      : null;
  const days = week ? weekOf(week) : [];
  const today = dayKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const byDay = new Map<string, Entry[]>();
  for (const entry of planned) {
    const key = entryDay(entry);
    if (key) byDay.set(key, [...(byDay.get(key) ?? []), entry]);
  }
  const inWeek = days.reduce((sum, key) => sum + (byDay.get(key)?.length ?? 0), 0);
  const step = (weeks: number) =>
    week && setChosenWeek(msToKey(keyToMs(week) + weeks * 7 * DAY_MS));
  const sendsInWeek = inWeek === 1 ? t`${inWeek} send` : t`${inWeek} sends`;

  return (
    <div
      data-open={open ? "true" : "false"}
      className="t-acc overflow-hidden rounded-xl border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex items-center gap-2">
          <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
          <span>
            {entries.length === 1
              ? t`Agenda · ${entries.length} send`
              : t`Agenda · ${entries.length} sends`}
          </span>
        </span>
        <span className="t-acc-chevron text-muted-foreground">
          <ChevronDown aria-hidden="true" className="size-4" />
        </span>
      </button>
      <div className="t-acc-panel">
        <div className="t-acc-panel-inner">
          <div className="border-t border-border">
            {week && firstWeek && lastWeek ? (
              <>
                <div className="flex items-center justify-between gap-2 px-4 py-2">
                  <span className="text-xs font-medium text-foreground tabular-nums">
                    {dayMonth(week)} – {dayMonth(days[6] as string)}
                    <span className="font-normal text-muted-foreground"> · {sendsInWeek}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 p-0"
                      aria-label={t`Previous week`}
                      disabled={week <= firstWeek}
                      onClick={() => step(-1)}
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 p-0"
                      aria-label={t`Next week`}
                      disabled={week >= lastWeek}
                      onClick={() => step(1)}
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </span>
                </div>
                <div className="overflow-x-auto border-t border-border">
                  <div className="grid min-w-[52rem] grid-cols-7 divide-x divide-border">
                    {days.map((key) => {
                      const list = byDay.get(key) ?? [];
                      return (
                        <div
                          key={key}
                          data-day={key}
                          className={cn(
                            "flex min-h-36 flex-col",
                            list.length === 0 && "agenda-empty",
                            key === today && "bg-muted/30",
                          )}
                        >
                          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
                            <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                              {weekdayName(key)}
                            </span>
                            <span
                              className={cn(
                                "inline-flex size-5 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                                key === today
                                  ? "bg-foreground text-background"
                                  : "text-foreground",
                              )}
                            >
                              {Number(key.slice(8))}
                            </span>
                          </div>
                          <ul className="flex flex-1 flex-col gap-1.5 p-1.5">
                            {list.map((entry, index) => (
                              <SendCard
                                key={`${entry.sequence.id}:${entry.step.id}`}
                                entry={entry}
                                index={index}
                              />
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : null}
            {held.length > 0 ? (
              <div className={cn("px-4 py-3", week ? "border-t border-border" : "")}>
                <p className="mb-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  {t`On hold`}
                </p>
                <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                  {held.map((entry, index) => (
                    <SendCard
                      key={`${entry.sequence.id}:${entry.step.id}`}
                      entry={entry}
                      index={index}
                    />
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
