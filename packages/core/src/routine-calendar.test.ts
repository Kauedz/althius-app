import { describe, expect, it } from "vitest";
import {
  expandRoutineOccurrences,
  expandSpaceRoutineCalendar,
  MAX_CALENDAR_OCCURRENCES,
} from "./routine-calendar.js";

describe("routine-calendar (F6)", () => {
  it("expands L (last day of month) and MON#2 (second Monday) in Sao Paulo timezone", () => {
    const start = new Date("2026-02-01T00:00:00.000Z");
    const end = new Date("2026-04-01T00:00:00.000Z");

    // 2026 is not a leap year -> Feb ends on Feb 28; Mar ends on Mar 31.
    // 09:00 America/Sao_Paulo (UTC-3) = 12:00Z.
    const lastDayRuns = expandRoutineOccurrences(
      {
        id: "r-last",
        crons: ["0 9 L * *"],
        timezone: "America/Sao_Paulo",
        active: true,
        nextRunAt: null,
      },
      start,
      end,
    );
    expect(lastDayRuns.map((d) => d.runAt.toISOString())).toEqual([
      "2026-02-28T12:00:00.000Z",
      "2026-03-31T12:00:00.000Z",
    ]);

    // Feb 2026: Feb 1 is Sunday -> Mondays are Feb 2 (#1), Feb 9 (#2).
    // Mar 2026: Mar 1 is Sunday -> Mondays are Mar 2 (#1), Mar 9 (#2).
    const secondMondayRuns = expandRoutineOccurrences(
      {
        id: "r-mon2",
        crons: ["0 9 * * MON#2"],
        timezone: "America/Sao_Paulo",
        active: true,
        nextRunAt: null,
      },
      start,
      end,
    );
    expect(secondMondayRuns.map((d) => d.runAt.toISOString())).toEqual([
      "2026-02-09T12:00:00.000Z",
      "2026-03-09T12:00:00.000Z",
    ]);
  });

  it("handles DST transitions cleanly in America/New_York", () => {
    // US Spring forward 2026: March 8, 2026 (EST -05:00 -> EDT -04:00)
    const start = new Date("2026-03-07T00:00:00.000Z");
    const end = new Date("2026-03-10T00:00:00.000Z");

    const runs = expandRoutineOccurrences(
      {
        id: "r-dst",
        crons: ["0 9 * * *"],
        timezone: "America/New_York",
        active: true,
        nextRunAt: null,
      },
      start,
      end,
    );
    expect(runs.map((d) => d.runAt.toISOString())).toEqual([
      "2026-03-07T14:00:00.000Z", // EST (UTC-5)
      "2026-03-08T13:00:00.000Z", // EDT (UTC-4)
      "2026-03-09T13:00:00.000Z", // EDT (UTC-4)
    ]);
  });

  it("caps occurrences per view at 200 and omits paused routines", () => {
    const start = new Date("2026-05-01T00:00:00.000Z");
    const end = new Date("2026-05-10T00:00:00.000Z");

    const capped = expandSpaceRoutineCalendar(
      [
        {
          id: "fast",
          crons: ["* * * * *"],
          timezone: "UTC",
          active: true,
          nextRunAt: null,
        },
        {
          id: "paused",
          crons: ["0 * * * *"],
          timezone: "UTC",
          active: false,
          nextRunAt: null,
        },
      ],
      start,
      end,
    );
    expect(MAX_CALENDAR_OCCURRENCES).toBe(200);
    expect(capped).toHaveLength(200);
    expect(capped.some((o) => o.routineId === "paused")).toBe(false);
  });
});
