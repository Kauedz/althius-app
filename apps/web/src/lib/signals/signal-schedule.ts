/** How often a signal run repeats; the person picks it, never types a cron. */
export const SIGNAL_FREQUENCIES = ["business-days", "daily", "weekly", "monthly"] as const;
export type SignalFrequency = (typeof SIGNAL_FREQUENCIES)[number];

export interface SignalSchedule {
  frequency: SignalFrequency;
  /** For weekly: the days it runs, 0 = Sunday. */
  weekdays: number[];
  /** For monthly: the day of the month, 1 to 28 so every month has it. */
  monthDay: number;
  /** The hour of the day it runs, as HH:MM. */
  time: string;
}

export const DEFAULT_SIGNAL_SCHEDULE: SignalSchedule = {
  frequency: "business-days",
  weekdays: [1],
  monthDay: 1,
  time: "09:00",
};

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The cron the routine system runs, from what the person chose. A clock that is not valid falls back to 09:00. */
export function signalScheduleCron(schedule: SignalSchedule): string {
  const [, hour = "09", minute = "00"] = CLOCK.exec(schedule.time) ?? CLOCK.exec("09:00") ?? [];
  const at = `${Number(minute)} ${Number(hour)}`;
  switch (schedule.frequency) {
    case "daily":
      return `${at} * * *`;
    case "weekly": {
      const days = [...new Set(schedule.weekdays.filter((day) => day >= 0 && day <= 6))].sort();
      return `${at} * * ${(days.length > 0 ? days : [1]).join(",")}`;
    }
    case "monthly":
      return `${at} ${Math.min(28, Math.max(1, Math.trunc(schedule.monthDay) || 1))} * *`;
    default:
      return `${at} * * 1-5`;
  }
}
