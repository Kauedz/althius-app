import { Cron } from "croner";
import {
  isOneShotRoutineCron,
  nextRoutineRunDate,
  unevenInterval,
  validTimezoneOrUtc,
} from "./cron.js";

export const MAX_CALENDAR_OCCURRENCES = 200;

export interface CalendarRoutineSource {
  id: string;
  crons: readonly string[];
  timezone: string;
  active: boolean;
  nextRunAt: string | Date | null;
}

export interface RoutineOccurrence {
  routineId: string;
  runAt: Date;
}

function toDateOrNull(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * Expands scheduled occurrences for a routine inside `[windowStart, windowEnd]`,
 * respecting its IANA timezone (and DST transitions) and capping output at `maxOccurrences`.
 */
export function expandRoutineOccurrences(
  routine: CalendarRoutineSource,
  windowStart: Date,
  windowEnd: Date,
  maxOccurrences = MAX_CALENDAR_OCCURRENCES,
): RoutineOccurrence[] {
  if (!routine.active || maxOccurrences <= 0) return [];
  const startMs = windowStart.getTime();
  const endMs = windowEnd.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [];
  }

  const nextAnchor = toDateOrNull(routine.nextRunAt);
  const zone = validTimezoneOrUtc(routine.timezone || "America/Sao_Paulo");
  const seen = new Set<number>();
  const timestamps: number[] = [];

  for (const rawCron of routine.crons) {
    const cron = rawCron.trim();
    if (!cron) continue;

    if (isOneShotRoutineCron(cron)) {
      if (nextAnchor) {
        const ts = nextAnchor.getTime();
        if (ts >= startMs && ts <= endMs && !seen.has(ts)) {
          seen.add(ts);
          timestamps.push(ts);
        }
      }
      continue;
    }

    if (cron.split(/\s+/).length !== 5) continue;

    let schedule: Cron;
    try {
      schedule = new Cron(cron, { paused: true, timezone: zone });
    } catch {
      continue;
    }

    const uneven = unevenInterval(cron);
    const initialAnchor = nextAnchor ?? new Date(startMs - 1);
    let cursor = new Date(
      Math.max(startMs - 1, nextAnchor ? nextAnchor.getTime() - 1 : startMs - 1),
    );
    if (uneven && nextAnchor && nextAnchor.getTime() >= startMs) {
      cursor = new Date(nextAnchor.getTime() - 1);
    }

    for (let guard = 0; guard < maxOccurrences; guard++) {
      let next: Date | null;
      try {
        next = uneven
          ? nextRoutineRunDate(cron, initialAnchor, cursor, zone)
          : schedule.nextRun(cursor);
      } catch {
        break;
      }
      if (!next) break;
      const ts = next.getTime();
      if (ts > endMs || ts <= cursor.getTime()) break;
      if (ts >= startMs && !seen.has(ts)) {
        seen.add(ts);
        timestamps.push(ts);
      }
      if (timestamps.length >= maxOccurrences) break;
      cursor = next;
    }
  }

  timestamps.sort((a, b) => a - b);
  return timestamps.slice(0, maxOccurrences).map((ts) => ({
    routineId: routine.id,
    runAt: new Date(ts),
  }));
}

/**
 * Expands and merges occurrences across all routines in a calendar view,
 * capped at `maxOccurrences` (default 200) in chronological order.
 */
export function expandSpaceRoutineCalendar(
  routines: readonly CalendarRoutineSource[],
  windowStart: Date,
  windowEnd: Date,
  maxOccurrences = MAX_CALENDAR_OCCURRENCES,
): RoutineOccurrence[] {
  if (maxOccurrences <= 0) return [];
  const all: RoutineOccurrence[] = [];
  for (const routine of routines) {
    const items = expandRoutineOccurrences(routine, windowStart, windowEnd, maxOccurrences);
    all.push(...items);
  }
  all.sort((a, b) => a.runAt.getTime() - b.runAt.getTime());
  return all.slice(0, maxOccurrences);
}
