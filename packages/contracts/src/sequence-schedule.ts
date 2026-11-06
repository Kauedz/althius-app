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
