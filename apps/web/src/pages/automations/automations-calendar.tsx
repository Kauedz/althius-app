import type { SpaceRoutineSummary } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";

export type CalendarSpan = "month" | "week";

export type CalendarEvent = {
  routineId: string;
  runAt: Date;
  routine: SpaceRoutineSummary;
};

const DAY_MS = 86_400_000;
/** Hours drawn in the week view; runs outside this range still show, pinned to the edge rows. */
const FIRST_HOUR = 6;
const LAST_HOUR = 23;
const MAX_CHIPS_PER_DAY = 3;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  day.setDate(day.getDate() - day.getDay());
  return day;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** The days a span shows: a full month grid (whole weeks) or one week. Local time, like the person reads it. */
export function calendarRange(cursor: Date, span: CalendarSpan): { start: Date; end: Date } {
  if (span === "week") {
    const start = startOfWeek(cursor);
    return { start, end: new Date(start.getTime() + 7 * DAY_MS - 1) };
  }
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  const start = startOfWeek(first);
  const lastWeekStart = startOfWeek(last);
  return { start, end: new Date(lastWeekStart.getTime() + 7 * DAY_MS - 1) };
}

export function shiftCursor(cursor: Date, span: CalendarSpan, delta: number): Date {
  const next = new Date(cursor);
  if (span === "week") next.setDate(next.getDate() + delta * 7);
  else next.setMonth(next.getMonth() + delta, 1);
  return next;
}

/** A soft tint from the bot's color, so chips read as that bot's without loud blocks of color. */
function chipStyle(color: string) {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : "#85858A";
  return { backgroundColor: `${hex}1f`, borderColor: `${hex}55` };
}

function EventChip({
  event,
  locale,
  onOpen,
}: {
  event: CalendarEvent;
  locale: string;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  const time = event.runAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <button
      type="button"
      onClick={() => onOpen(event.routine)}
      disabled={event.routine.editable === false}
      title={`${time} · ${event.routine.name} · ${event.routine.botName}`}
      data-testid="automations-calendar-chip"
      style={chipStyle(event.routine.botColor)}
      className={`flex w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-start text-[11.5px] leading-tight text-foreground transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
        event.routine.active ? "" : "opacity-55"
      }`}
    >
      <span className="shrink-0 tabular-nums text-muted-foreground">{time}</span>
      <span className="truncate">{event.routine.name}</span>
    </button>
  );
}

/**
 * Calendar for automations: a month grid of whole weeks with event chips per day, or a week of
 * hourly time slots. Prev/next and "Hoje" move the window; today is highlighted.
 */
export function AutomationsCalendar({
  events,
  cursor,
  span,
  onCursorChange,
  onSpanChange,
  onOpen,
}: {
  events: CalendarEvent[];
  cursor: Date;
  span: CalendarSpan;
  onCursorChange: (next: Date) => void;
  onSpanChange: (next: CalendarSpan) => void;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";
  const today = new Date();
  const range = calendarRange(cursor, span);
  const startMs = range.start.getTime();
  const endMs = range.end.getTime();
  const days = useMemo(() => {
    const list: Date[] = [];
    for (let time = startMs; time <= endMs; time += DAY_MS) {
      list.push(startOfDay(new Date(time)));
    }
    // DST-safe: rebuild by calendar day rather than trusting 24h steps.
    return list.filter((day, index) => index === 0 || !sameDay(day, list[index - 1] as Date));
  }, [startMs, endMs]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const key = dayKey(event.runAt);
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return map;
  }, [events]);
  const weekdayNames = days
    .slice(0, 7)
    .map((day) => day.toLocaleDateString(locale, { weekday: "short" }));
  const title =
    span === "month"
      ? cursor.toLocaleDateString(locale, { month: "long", year: "numeric" })
      : `${range.start.toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${range.end.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="ui-card flex flex-col overflow-hidden p-0" data-testid="automations-calendar">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={span === "month" ? t`Previous month` : t`Previous week`}
            onClick={() => onCursorChange(shiftCursor(cursor, span, -1))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={span === "month" ? t`Next month` : t`Next week`}
            onClick={() => onCursorChange(shiftCursor(cursor, span, 1))}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
          <h2
            className="ms-2 font-heading text-lg tracking-wide capitalize"
            data-testid="automations-calendar-title"
          >
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => onCursorChange(new Date())}
          >
            <Trans>Today</Trans>
          </Button>
          <div className="flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-1">
            {(["month", "week"] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant="ghost"
                aria-pressed={span === value}
                className={`rounded-full ${span === value ? "bg-panel shadow-sm hover:bg-panel" : ""}`}
                onClick={() => onSpanChange(value)}
              >
                {value === "month" ? <Trans>Month</Trans> : <Trans>Week</Trans>}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {span === "month" ? (
        <div className="grid grid-cols-7" data-testid="automations-month-grid">
          {weekdayNames.map((name) => (
            <div
              key={name}
              className="border-b border-border/60 px-2 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
            >
              {name}
            </div>
          ))}
          {days.map((day, index) => {
            const dayEvents = byDay.get(dayKey(day)) ?? [];
            const inMonth = day.getMonth() === cursor.getMonth();
            const isToday = sameDay(day, today);
            return (
              <div
                key={dayKey(day)}
                data-today={isToday || undefined}
                className={`flex min-h-[104px] min-w-0 flex-col gap-1 border-border/50 p-1.5 ${
                  index % 7 === 6 ? "" : "border-e"
                } ${index < days.length - 7 ? "border-b" : ""} ${inMonth ? "" : "bg-foreground/[0.02]"}`}
              >
                <span
                  className={`grid size-6 place-items-center self-end rounded-full text-[12px] tabular-nums ${
                    isToday
                      ? "bg-primary font-semibold text-primary-foreground"
                      : inMonth
                        ? "text-foreground/80"
                        : "text-muted-foreground/50"
                  }`}
                >
                  {day.getDate()}
                </span>
                {dayEvents.slice(0, MAX_CHIPS_PER_DAY).map((event) => (
                  <EventChip
                    key={`${event.routineId}:${event.runAt.getTime()}`}
                    event={event}
                    locale={locale}
                    onOpen={onOpen}
                  />
                ))}
                {dayEvents.length > MAX_CHIPS_PER_DAY ? (
                  <span className="px-1.5 text-[11px] text-muted-foreground">
                    {t`+${dayEvents.length - MAX_CHIPS_PER_DAY} more`}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <WeekGrid days={days} byDay={byDay} today={today} locale={locale} onOpen={onOpen} />
      )}
      {events.length === 0 ? (
        <p className="border-t border-border/60 px-4 py-3 text-center font-hand text-base text-muted-foreground">
          <Trans>No scheduled occurrences in this period.</Trans>
        </p>
      ) : null}
    </div>
  );
}

function WeekGrid({
  days,
  byDay,
  today,
  locale,
  onOpen,
}: {
  days: Date[];
  byDay: Map<string, CalendarEvent[]>;
  today: Date;
  locale: string;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  const hours: number[] = [];
  for (let hour = FIRST_HOUR; hour <= LAST_HOUR; hour++) hours.push(hour);
  const slotOf = (date: Date) => Math.min(LAST_HOUR, Math.max(FIRST_HOUR, date.getHours()));
  return (
    <div className="max-h-[640px] overflow-auto" data-testid="automations-week-grid">
      <div className="grid min-w-[720px] grid-cols-[56px_repeat(7,minmax(0,1fr))]">
        <div className="sticky top-0 z-10 border-b border-border/60 bg-panel" />
        {days.map((day) => {
          const isToday = sameDay(day, today);
          return (
            <div
              key={dayKey(day)}
              className="sticky top-0 z-10 flex flex-col items-center gap-0.5 border-b border-s border-border/60 bg-panel py-2"
            >
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                {day.toLocaleDateString(locale, { weekday: "short" })}
              </span>
              <span
                className={`grid size-7 place-items-center rounded-full text-[13px] tabular-nums ${
                  isToday
                    ? "bg-primary font-semibold text-primary-foreground"
                    : "text-foreground/80"
                }`}
              >
                {day.getDate()}
              </span>
            </div>
          );
        })}
        {hours.map((hour) => (
          <div key={hour} className="contents">
            <div className="border-b border-border/40 px-2 pt-1 text-end text-[11px] tabular-nums text-muted-foreground">
              {`${String(hour).padStart(2, "0")}:00`}
            </div>
            {days.map((day) => {
              const slotEvents = (byDay.get(dayKey(day)) ?? []).filter(
                (event) => slotOf(event.runAt) === hour,
              );
              const isToday = sameDay(day, today);
              return (
                <div
                  key={`${dayKey(day)}:${hour}`}
                  className={`flex min-h-11 min-w-0 flex-col gap-0.5 border-b border-s border-border/40 p-0.5 ${
                    isToday ? "bg-primary/[0.04]" : ""
                  }`}
                >
                  {slotEvents.map((event) => (
                    <EventChip
                      key={`${event.routineId}:${event.runAt.getTime()}`}
                      event={event}
                      locale={locale}
                      onOpen={onOpen}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
