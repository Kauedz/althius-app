// Copiado do OpenBot: packages/ui/src/features/conversation/RoutineCalendar.tsx ->
// apps/web/src/pages/automations/routine-calendar.tsx. Mesmas visões (dia, semana, mês), mesmos estados por execução
// (ativa, pausada, falhou, concluída), a lista "Próximas" e o aviso de troca de horário; o Solid virou React e o visual
// segue o calendário que o Althius já tinha (cartão, pílulas, cor do bot).
import type { RoutineCalendarStatus, SpaceRoutineSummary } from "@althius/contracts";
import {
  addCalendarDays,
  addCalendarMonths,
  type CalendarDay,
  calendarDayDate,
  calendarDayOf,
  calendarDays,
  calendarHourOf,
  calendarMonthStart,
  calendarWeekStart,
  clockChangeDay,
} from "@althius/core";
import { BotAvatar, Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, ChevronLeft, ChevronRight, CirclePause, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export type RoutineCalendarView = "month" | "week" | "day";

export interface RoutineCalendarEntryRun {
  id: string;
  routineId: string;
  at: string;
  status: RoutineCalendarStatus;
}

interface CalendarEntry {
  run: RoutineCalendarEntryRun;
  routine: SpaceRoutineSummary;
}

const DAY_CELL_LIMIT = { week: 4, month: 3 } as const;
const UPCOMING_LIMIT = 6;
/** Sunday, like the calendar the app already had. */
const WEEK_STARTS_ON = 0;

/** The days a view shows: one day, one week, or the whole weeks of a month. */
export function routineCalendarDays(anchor: CalendarDay, view: RoutineCalendarView): CalendarDay[] {
  if (view === "day") return [anchor];
  if (view === "week") return calendarDays(calendarWeekStart(anchor, WEEK_STARTS_ON), 7);
  const next = addCalendarMonths(anchor, 1);
  const days: CalendarDay[] = [];
  for (let week = calendarWeekStart(calendarMonthStart(anchor), WEEK_STARTS_ON); week < next; ) {
    days.push(...calendarDays(week, 7));
    week = addCalendarDays(week, 7);
  }
  return days;
}

/** The person's own zone, so a run shows on the day and hour they live it. */
export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
}

/** A soft tint from the bot's color, so runs read as that bot's without loud blocks of color. */
function tint(color: string) {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : "#85858A";
  return { backgroundColor: `${hex}1f`, borderColor: `${hex}55` };
}

export function RoutineCalendar({
  routines,
  runs,
  now,
  timeZone,
  state = "ready",
  errorText,
  onRetry,
  onRangeChange,
  onOpen,
}: {
  routines: SpaceRoutineSummary[];
  runs: RoutineCalendarEntryRun[];
  now: Date;
  timeZone: string;
  state?: "ready" | "loading" | "error";
  errorText?: string;
  onRetry?: () => void;
  onRangeChange?: (first: CalendarDay, last: CalendarDay) => void;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";
  const today = calendarDayOf(now, timeZone);
  const [view, setView] = useState<RoutineCalendarView>("week");
  const [anchor, setAnchor] = useState<CalendarDay>(today);
  const visibleDays = useMemo(() => routineCalendarDays(anchor, view), [anchor, view]);
  const first = visibleDays[0] ?? anchor;
  const last = visibleDays.at(-1) ?? anchor;

  useEffect(() => {
    onRangeChange?.(first, last);
  }, [first, last, onRangeChange]);

  const entries = useMemo(() => {
    const byId = new Map(routines.map((routine) => [routine.id, routine]));
    const result: CalendarEntry[] = [];
    for (const run of runs) {
      const routine = byId.get(run.routineId);
      if (routine) result.push({ run, routine });
    }
    return result.sort((left, right) => Date.parse(left.run.at) - Date.parse(right.run.at));
  }, [routines, runs]);

  const entriesByDay = useMemo(() => {
    const byDay = new Map<CalendarDay, CalendarEntry[]>();
    const pausedDays = new Set<string>();
    for (const entry of entries) {
      const day = calendarDayOf(new Date(entry.run.at), timeZone);
      // A paused schedule shows once a day, not once per time it would have run.
      if (entry.run.status === "paused") {
        const pausedDay = `${entry.routine.id}@${day}`;
        if (pausedDays.has(pausedDay)) continue;
        pausedDays.add(pausedDay);
      }
      const list = byDay.get(day);
      if (list) list.push(entry);
      else byDay.set(day, [entry]);
    }
    return byDay;
  }, [entries, timeZone]);

  const upcoming = useMemo(
    () =>
      entries
        .filter(
          (entry) => entry.run.status === "active" && Date.parse(entry.run.at) >= now.getTime(),
        )
        .slice(0, UPCOMING_LIMIT),
    [entries, now],
  );

  const outsideMonth = (day: CalendarDay) =>
    view === "month" && calendarMonthStart(day) !== calendarMonthStart(anchor);
  const clockChange = clockChangeDay(
    visibleDays.filter((day) => !outsideMonth(day)),
    timeZone,
  );

  const dayText = (day: CalendarDay, options: Intl.DateTimeFormatOptions) =>
    calendarDayDate(day).toLocaleDateString(locale, { ...options, timeZone: "UTC" });
  const longDay = (day: CalendarDay) =>
    dayText(day, { weekday: "long", month: "long", day: "numeric" });
  const timeText = (at: string) =>
    new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone });
  const statusText = (status: RoutineCalendarStatus) =>
    status === "paused"
      ? t`Paused`
      : status === "failed"
        ? t`Failed`
        : status === "completed"
          ? t`Completed`
          : t`Active`;

  const rangeLabel =
    view === "day"
      ? longDay(first)
      : view === "month"
        ? dayText(anchor, { month: "long", year: "numeric" })
        : `${dayText(first, { day: "numeric", month: "short" })} – ${dayText(last, { day: "numeric", month: "short", year: "numeric" })}`;

  const step = (direction: -1 | 1) =>
    setAnchor(
      view === "month"
        ? addCalendarMonths(anchor, direction)
        : addCalendarDays(anchor, direction * (view === "week" ? 7 : 1)),
    );
  const showsToday =
    view === "month"
      ? calendarMonthStart(anchor) === calendarMonthStart(today)
      : visibleDays.includes(today);
  const openDay = (day: CalendarDay) => {
    setAnchor(day);
    setView("day");
  };

  const upcomingWhen = (at: string) => {
    const day = calendarDayOf(new Date(at), timeZone);
    const time = timeText(at);
    if (day === today) return t`Today, ${time}`;
    if (day === addCalendarDays(today, 1)) return t`Tomorrow, ${time}`;
    const date = dayText(day, { weekday: "short", day: "numeric", month: "short" });
    return `${date}, ${time}`;
  };

  return (
    <section
      className="ui-card flex flex-col overflow-hidden p-0"
      data-testid="automations-calendar"
      data-view={view}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={
              view === "month"
                ? t`Previous month`
                : view === "week"
                  ? t`Previous week`
                  : t`Previous day`
            }
            onClick={() => step(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={
              view === "month" ? t`Next month` : view === "week" ? t`Next week` : t`Next day`
            }
            onClick={() => step(1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
          <h2
            className="ms-2 font-heading text-lg tracking-wide capitalize"
            aria-live="polite"
            data-testid="automations-calendar-title"
          >
            {rangeLabel}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={showsToday}
            onClick={() => setAnchor(today)}
          >
            <Trans>Today</Trans>
          </Button>
          <div className="flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-1">
            {(["day", "week", "month"] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant="ghost"
                aria-pressed={view === value}
                className={`rounded-full ${view === value ? "bg-panel shadow-sm hover:bg-panel" : ""}`}
                onClick={() => setView(value)}
              >
                {value === "day" ? (
                  <Trans>Day</Trans>
                ) : value === "week" ? (
                  <Trans>Week</Trans>
                ) : (
                  <Trans>Month</Trans>
                )}
              </Button>
            ))}
          </div>
        </div>
      </div>
      {clockChange ? (
        <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
          {t`Clocks change on ${longDay(clockChange)}.`}
        </p>
      ) : null}

      {state === "error" ? (
        <div role="alert" className="flex items-center justify-between gap-3 p-4 text-sm">
          <span className="text-destructive">{errorText ?? t`Could not load the calendar`}</span>
          {onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry}>
              <Trans>Try again</Trans>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row" aria-busy={state === "loading" || undefined}>
          <div className="min-w-0 flex-1">
            {view === "day" ? (
              <DayView
                entries={entriesByDay.get(anchor) ?? []}
                timeZone={timeZone}
                locale={locale}
                timeText={timeText}
                statusText={statusText}
                onOpen={onOpen}
              />
            ) : (
              <div className="overflow-x-auto">
                <div className="min-w-[640px]">
                  {view === "month" ? (
                    <div className="grid grid-cols-7" aria-hidden="true">
                      {visibleDays.slice(0, 7).map((day) => (
                        <span
                          key={day}
                          className="border-b border-border/60 px-2 py-2 text-xs font-medium text-muted-foreground"
                        >
                          {dayText(day, { weekday: "short" })}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <ol
                    className="grid grid-cols-7"
                    data-testid={
                      view === "month" ? "automations-month-grid" : "automations-week-grid"
                    }
                  >
                    {visibleDays.map((day, index) => {
                      const dayEntries = entriesByDay.get(day) ?? [];
                      const limit = DAY_CELL_LIMIT[view];
                      const hidden = Math.max(0, dayEntries.length - limit);
                      const isToday = day === today;
                      const outside = outsideMonth(day);
                      return (
                        <li
                          key={day}
                          aria-current={isToday ? "date" : undefined}
                          data-today={isToday || undefined}
                          data-day={day}
                          className={`flex min-w-0 flex-col gap-1 border-border/50 p-1.5 ${
                            view === "month" ? "min-h-[104px]" : "min-h-[220px]"
                          } ${index % 7 === 6 ? "" : "border-e"} ${
                            index < visibleDays.length - 7 ? "border-b" : ""
                          } ${outside ? "bg-foreground/[0.02]" : ""} ${
                            day < today ? "opacity-80" : ""
                          }`}
                        >
                          <Button
                            variant="ghost"
                            size="xs"
                            className="h-auto gap-1 self-end rounded-full px-1.5 py-0.5"
                            aria-label={t`Open ${longDay(day)}`}
                            onClick={() => openDay(day)}
                          >
                            {view === "week" ? (
                              <span className="text-xs text-muted-foreground">
                                {dayText(day, { weekday: "short" })}
                              </span>
                            ) : null}
                            <span
                              className={`grid size-6 place-items-center rounded-full text-[12px] tabular-nums ${
                                isToday
                                  ? "bg-primary font-semibold text-primary-foreground"
                                  : outside
                                    ? "text-muted-foreground/50"
                                    : "text-foreground/80"
                              }`}
                            >
                              {dayText(day, { day: "numeric" })}
                            </span>
                          </Button>
                          {dayEntries.slice(0, limit).map((entry) => (
                            <RunChip
                              key={entry.run.id}
                              entry={entry}
                              time={timeText(entry.run.at)}
                              label={t`${entry.routine.name}, ${timeText(entry.run.at)}, ${statusText(entry.run.status)}`}
                              onOpen={onOpen}
                            />
                          ))}
                          {hidden > 0 ? (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="h-auto justify-start px-1.5 text-xs text-muted-foreground"
                              aria-label={t`Show all ${dayEntries.length} on ${longDay(day)}`}
                              onClick={() => openDay(day)}
                            >
                              {t`+${hidden} more`}
                            </Button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            )}
          </div>

          <aside
            className="border-t border-border/60 p-4 lg:w-72 lg:shrink-0 lg:border-s lg:border-t-0"
            aria-labelledby="routine-calendar-upcoming"
          >
            <h3 id="routine-calendar-upcoming" className="mb-2 text-sm font-medium">
              <Trans>Upcoming</Trans>
            </h3>
            {upcoming.length > 0 ? (
              <ul className="flex flex-col gap-1" data-testid="automations-upcoming">
                {upcoming.map((entry) => (
                  <EntryRow
                    key={entry.run.id}
                    entry={entry}
                    when={upcomingWhen(entry.run.at)}
                    statusText={statusText}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                <Trans>Nothing scheduled ahead.</Trans>
              </p>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}

function DayView({
  entries,
  timeZone,
  locale,
  timeText,
  statusText,
  onOpen,
}: {
  entries: CalendarEntry[];
  timeZone: string;
  locale: string;
  timeText: (at: string) => string;
  statusText: (status: RoutineCalendarStatus) => string;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  const hours = useMemo(() => {
    const byHour = new Map<number, CalendarEntry[]>();
    for (const entry of entries) {
      const hour = calendarHourOf(new Date(entry.run.at), timeZone);
      const list = byHour.get(hour);
      if (list) list.push(entry);
      else byHour.set(hour, [entry]);
    }
    return [...byHour.entries()];
  }, [entries, timeZone]);
  if (hours.length === 0) {
    return (
      <p
        className="p-6 text-center font-hand text-base text-muted-foreground"
        data-testid="automations-day-view"
      >
        <Trans>Nothing runs on this day.</Trans>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 p-4" data-testid="automations-day-view">
      {hours.map(([hour, group]) => (
        <section key={hour} className="grid grid-cols-[56px_minmax(0,1fr)] gap-2">
          <h3 className="pt-2 text-end text-xs tabular-nums text-muted-foreground">
            {new Date(group[0]?.run.at ?? 0).toLocaleTimeString(locale, {
              hour: "2-digit",
              minute: "2-digit",
              timeZone,
            })}
          </h3>
          <ul className="flex flex-col gap-1">
            {group.map((entry) => (
              <EntryRow
                key={entry.run.id}
                entry={entry}
                when={timeText(entry.run.at)}
                statusText={statusText}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function RunChip({
  entry,
  time,
  label,
  onOpen,
}: {
  entry: CalendarEntry;
  time: string;
  label: string;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(entry.routine)}
      disabled={entry.routine.editable === false}
      aria-label={label}
      title={`${label} · ${entry.routine.botName}`}
      data-testid="automations-calendar-chip"
      data-status={entry.run.status}
      style={tint(entry.routine.botColor)}
      className={`flex w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-start text-xs leading-tight text-foreground transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
        entry.run.status === "paused" ? "opacity-55" : ""
      }`}
    >
      <StatusMark status={entry.run.status} />
      <span className="shrink-0 tabular-nums text-muted-foreground">{time}</span>
      <span className="truncate">{entry.routine.name}</span>
    </button>
  );
}

function EntryRow({
  entry,
  when,
  statusText,
  onOpen,
}: {
  entry: CalendarEntry;
  when: string;
  statusText: (status: RoutineCalendarStatus) => string;
  onOpen: (routine: SpaceRoutineSummary) => void;
}) {
  return (
    <li data-status={entry.run.status}>
      <button
        type="button"
        onClick={() => onOpen(entry.routine)}
        disabled={entry.routine.editable === false}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
      >
        <BotAvatar color={entry.routine.botColor} identity={entry.routine.botId} size={24} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{entry.routine.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {`${when} · ${statusText(entry.run.status)}`}
          </span>
        </span>
        <StatusMark status={entry.run.status} />
      </button>
    </li>
  );
}

/** Copiado do OpenBot: RoutineCalendarStatusMark. */
function StatusMark({ status }: { status: RoutineCalendarStatus }) {
  return (
    <span
      className={`grid size-3.5 shrink-0 place-items-center ${
        status === "failed"
          ? "text-destructive"
          : status === "completed"
            ? "text-success"
            : "text-muted-foreground"
      }`}
      data-status={status}
      aria-hidden="true"
    >
      {status === "paused" ? (
        <CirclePause size={14} />
      ) : status === "failed" ? (
        <X size={14} />
      ) : status === "completed" ? (
        <Check size={14} />
      ) : (
        <span className="size-1.5 rounded-full bg-current" />
      )}
    </span>
  );
}
