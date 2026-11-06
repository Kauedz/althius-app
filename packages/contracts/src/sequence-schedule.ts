import { z } from "zod";

/** ISO weekdays, Monday is 1 and Sunday is 7. */
export const SEND_DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

/** Nothing is sent from 22:00 to 07:00, whatever a sequence asks for: nobody should get a message in the night. */
export const NIGHT_BLOCK = { start: "22:00", end: "07:00" } as const;
const EARLIEST_SEND = NIGHT_BLOCK.end;
const LATEST_SEND = NIGHT_BLOCK.start;

/** A stored window cut to the hours sending is allowed; null when none of it is left. */
export function clampWindow(
  windowStart: string,
  windowEnd: string,
): { windowStart: string; windowEnd: string } | null {
  const start = windowStart < EARLIEST_SEND ? EARLIEST_SEND : windowStart;
  const end = windowEnd > LATEST_SEND ? LATEST_SEND : windowEnd;
  return start < end ? { windowStart: start, windowEnd: end } : null;
}

/**
 * When a sequence may send and how fast: the days and the hours, in the time zone of whoever runs it, at most so
 * many a day and a pause between one send and the next.
 */
export const SequenceScheduleSchema = z
  .object({
    timezone: z.string().min(1).max(64).refine(isTimeZone, "Unknown time zone"),
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    windowStart: clock,
    windowEnd: clock,
    dailyLimit: z.number().int().min(1).max(500),
    intervalMinutes: z.number().int().min(0).max(1440),
    /** Whether the sequence may send on a holiday. Off by default: it waits for the next day that is not one. */
    sendOnHolidays: z.boolean().default(false),
  })
  .refine((schedule) => schedule.windowStart >= EARLIEST_SEND, {
    message: "Nothing is sent before 07:00",
    path: ["windowStart"],
  })
  .refine((schedule) => schedule.windowEnd <= LATEST_SEND, {
    message: "Nothing is sent after 22:00",
    path: ["windowEnd"],
  })
  .refine((schedule) => schedule.windowStart < schedule.windowEnd, {
    message: "The window must end after it starts",
    path: ["windowEnd"],
  });
export type SequenceSchedule = z.infer<typeof SequenceScheduleSchema>;

/** The suggestion of the prototype for every new sequence. */
export const DEFAULT_SCHEDULE: SequenceSchedule = {
  timezone: "America/Sao_Paulo",
  days: [1, 2, 3, 4, 5],
  windowStart: "09:00",
  windowEnd: "17:00",
  dailyLimit: 3,
  intervalMinutes: 30,
  sendOnHolidays: false,
};

/** The wall clock of an instant in a time zone: its ISO weekday, "HH:MM" and "YYYY-MM-DD". */
export function localClock(
  at: Date,
  timezone: string,
): { weekday: number; time: string; day: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  const weekday =
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday ?? "") + 1;
  return {
    weekday,
    time: `${parts.hour}:${parts.minute}`,
    day: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function parseClockMinutes(time: string): number {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return h * 60 + m;
}

export function formatClockMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Advances date forward to the nearest day included in sendDays. */
export function advanceToNextSendDay(
  from: Date,
  sendDays: readonly number[],
  timezone: string,
): Date {
  let curr = new Date(from);
  for (let i = 0; i < 14; i++) {
    const { weekday } = localClock(curr, timezone);
    if (sendDays.includes(weekday)) return curr;
    curr = new Date(curr.getTime() + 24 * 60 * 60 * 1000);
  }
  return curr;
}

/** Advances date forward by a number of days included in sendDays. */
export function advanceByScheduleDays(
  from: Date,
  count: number,
  sendDays: readonly number[],
  timezone: string,
): Date {
  let curr = new Date(from);
  let left = count;
  while (left > 0) {
    curr = new Date(curr.getTime() + 24 * 60 * 60 * 1000);
    const { weekday } = localClock(curr, timezone);
    if (sendDays.includes(weekday)) {
      left -= 1;
    }
  }
  return curr;
}

export interface StepScheduleInput {
  order: number;
  delayDays: number;
  status: string;
  sentAt?: string | null;
}

export interface ProjectedStep {
  order: number;
  status: "pending" | "sent" | "skipped";
  sentAt: string | null;
  /** ISO date string "YYYY-MM-DD" in sequence's timezone */
  day: string;
  /** Local time "HH:MM" in sequence's timezone */
  time: string;
  /** Whether the projected date is on the same local day as now */
  isToday: boolean;
  /** Day of week (1=Mon, 7=Sun) */
  weekday: number;
}

/** Projects when each step of a sequence is scheduled to go out. */
export function projectStepSchedules(options: {
  schedule: SequenceSchedule;
  steps: StepScheduleInput[];
  approvedAt?: string | null;
  now?: Date;
}): ProjectedStep[] {
  const { schedule, steps } = options;
  const now = options.now ?? new Date();
  const nowClock = localClock(now, schedule.timezone);
  const windowStartMin = parseClockMinutes(schedule.windowStart);
  const windowEndMin = parseClockMinutes(schedule.windowEnd);
  const intervalMin = schedule.intervalMinutes;

  const result: ProjectedStep[] = [];
  const sendsPerDay: Record<string, number> = {};

  for (const step of steps) {
    if (step.status === "sent" && step.sentAt) {
      const sentDate = new Date(step.sentAt);
      const clock = localClock(sentDate, schedule.timezone);
      sendsPerDay[clock.day] = (sendsPerDay[clock.day] ?? 0) + 1;
      result.push({
        order: step.order,
        status: "sent",
        sentAt: step.sentAt,
        day: clock.day,
        time: clock.time,
        isToday: clock.day === nowClock.day,
        weekday: clock.weekday,
      });
    }
  }

  const ordered = [...steps].sort((a, b) => a.order - b.order);
  let prevDate: Date | null = null;
  let prevTimeMin: number = windowStartMin;

  const lastSent = ordered.findLast((s) => s.status === "sent" && s.sentAt);
  if (lastSent && lastSent.sentAt) {
    prevDate = new Date(lastSent.sentAt);
    const clock = localClock(prevDate, schedule.timezone);
    prevTimeMin = parseClockMinutes(clock.time);
  } else if (options.approvedAt) {
    prevDate = new Date(options.approvedAt);
    const clock = localClock(prevDate, schedule.timezone);
    prevTimeMin = parseClockMinutes(clock.time);
  }

  for (const step of ordered) {
    if (step.status === "sent") continue;
    if (step.status === "skipped") {
      result.push({
        order: step.order,
        status: "skipped",
        sentAt: null,
        day: "",
        time: "",
        isToday: false,
        weekday: 0,
      });
      continue;
    }

    let targetDate: Date;
    let targetTimeMin: number;

    if (!prevDate) {
      targetDate = advanceToNextSendDay(now, schedule.days, schedule.timezone);
      const targetClock = localClock(targetDate, schedule.timezone);
      if (targetClock.day === nowClock.day) {
        const nowMin = parseClockMinutes(nowClock.time);
        if (nowMin < windowStartMin) {
          targetTimeMin = windowStartMin;
        } else if (
          nowMin < windowEndMin &&
          (sendsPerDay[targetClock.day] ?? 0) < schedule.dailyLimit
        ) {
          targetTimeMin = nowMin;
        } else {
          targetDate = advanceToNextSendDay(
            new Date(targetDate.getTime() + 24 * 60 * 60 * 1000),
            schedule.days,
            schedule.timezone,
          );
          targetTimeMin = windowStartMin;
        }
      } else {
        targetTimeMin = windowStartMin;
      }
    } else {
      if (step.delayDays === 0) {
        targetDate = prevDate;
        targetTimeMin = prevTimeMin + intervalMin;
      } else {
        targetDate = advanceByScheduleDays(
          prevDate,
          step.delayDays,
          schedule.days,
          schedule.timezone,
        );
        targetTimeMin = windowStartMin;
      }

      targetDate = advanceToNextSendDay(targetDate, schedule.days, schedule.timezone);
      let targetClock = localClock(targetDate, schedule.timezone);

      const countOnDay = sendsPerDay[targetClock.day] ?? 0;
      if (targetTimeMin >= windowEndMin || countOnDay >= schedule.dailyLimit) {
        targetDate = advanceToNextSendDay(
          new Date(targetDate.getTime() + 24 * 60 * 60 * 1000),
          schedule.days,
          schedule.timezone,
        );
        targetClock = localClock(targetDate, schedule.timezone);
        targetTimeMin = windowStartMin;
      }

      const isPast =
        targetClock.day < nowClock.day ||
        (targetClock.day === nowClock.day && targetTimeMin < parseClockMinutes(nowClock.time));
      if (isPast && !lastSent) {
        if (schedule.days.includes(nowClock.weekday)) {
          const nowMin = parseClockMinutes(nowClock.time);
          if (nowMin < windowEndMin && (sendsPerDay[nowClock.day] ?? 0) < schedule.dailyLimit) {
            targetDate = now;
            targetClock = nowClock;
            targetTimeMin = Math.max(nowMin, windowStartMin);
          } else {
            targetDate = advanceToNextSendDay(
              new Date(now.getTime() + 24 * 60 * 60 * 1000),
              schedule.days,
              schedule.timezone,
            );
            targetClock = localClock(targetDate, schedule.timezone);
            targetTimeMin = windowStartMin;
          }
        }
      }
    }

    const finalClock = localClock(targetDate, schedule.timezone);
    const finalDay = finalClock.day;
    const finalTime = formatClockMinutes(targetTimeMin);
    sendsPerDay[finalDay] = (sendsPerDay[finalDay] ?? 0) + 1;

    prevDate = targetDate;
    prevTimeMin = targetTimeMin;

    result.push({
      order: step.order,
      status: "pending",
      sentAt: null,
      day: finalDay,
      time: finalTime,
      isToday: finalDay === nowClock.day,
      weekday: finalClock.weekday,
    });
  }

  return result.sort((a, b) => a.order - b.order);
}

/** Whether a send may go out now: on a chosen day, from the start of the window up to, not including, its end. */
export function isSendTime(now: Date, schedule: SequenceSchedule): boolean {
  const local = localClock(now, schedule.timezone);
  return (
    schedule.days.includes(local.weekday) &&
    local.time >= schedule.windowStart &&
    local.time < schedule.windowEnd
  );
}

/** How many of these sends fell on the same day as `now`, by the wall clock of the time zone. */
export function sentOnLocalDay(sentAt: readonly Date[], now: Date, timezone: string): number {
  const today = localClock(now, timezone).day;
  return sentAt.filter((at) => localClock(at, timezone).day === today).length;
}
