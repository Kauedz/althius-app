import type { Sequence, SequenceStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronDown, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DAY_MS, keyToMs, mondayOf, msToKey, weekOf } from "../../lib/calendar/date-grid";
import { ChannelMark } from "./channel-mark";
import { useChannelLabels } from "./sequence-labels";
import { clock, dayKey, useWaitReason } from "./sequence-times";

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
        title={`${entry.step.order}. ${entry.step.title} · ${channels[entry.step.channel]}${reason ? ` · ${reason}` : ""}`}
        className="focus-brand flex flex-col gap-0.5 rounded-lg border border-border/60 bg-card px-2 py-1.5 transition-colors hover:bg-foreground/[0.04]"
      >
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground tabular-nums">
          <ChannelMark channel={entry.step.channel} size={14} />
          {at ? <span>{at}</span> : null}
          {reason ? (
            <span aria-hidden="true" className="ml-auto size-1.5 rounded-full bg-warning" />
          ) : null}
        </span>
        <span className="truncate text-xs font-medium text-foreground">{entry.sequence.name}</span>
        <span className="sr-only">
          {entry.step.order}. {entry.step.title} · {channels[entry.step.channel]}
          {reason ? ` · ${reason}` : ""}
        </span>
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
      className="t-acc overflow-hidden rounded-xl border border-border/60"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="focus-brand flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-sm text-foreground transition-colors duration-150 hover:bg-foreground/[0.03] motion-reduce:transition-none"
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
          <div className="border-t border-border/50">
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
                <div className="overflow-x-auto border-t border-border/50">
                  <div className="grid min-w-[52rem] grid-cols-7 divide-x divide-border/50">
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
                          <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-2">
                            <span className="label-brand">{weekdayName(key)}</span>
                            <span
                              className={cn(
                                "inline-flex size-5 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                                key === today
                                  ? "bg-primary text-primary-foreground"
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
                <p className="label-brand mb-2">{t`On hold`}</p>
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
