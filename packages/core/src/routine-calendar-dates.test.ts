import { describe, expect, it } from "vitest";
import {
  addCalendarMonths,
  calendarDayOf,
  calendarHourOf,
  calendarWeekStart,
  clockChangeDay,
} from "./routine-calendar-dates.js";

describe("routine calendar days", () => {
  it("places an instant on the day and hour of the person's zone", () => {
    const instant = new Date("2026-12-05T01:30:00.000Z");
    expect(calendarDayOf(instant, "America/Sao_Paulo")).toBe("2026-12-04");
    expect(calendarHourOf(instant, "America/Sao_Paulo")).toBe(22);
    expect(calendarDayOf(instant, "UTC")).toBe("2026-12-05");
  });

  it("starts weeks on the chosen weekday and moves by whole months", () => {
    expect(calendarWeekStart("2026-12-04", 0)).toBe("2026-11-29");
    expect(calendarWeekStart("2026-12-04", 1)).toBe("2026-11-30");
    expect(addCalendarMonths("2026-01-31", 1)).toBe("2026-02-01");
  });

  it("finds the day the clocks change", () => {
    const days = ["2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09"];
    expect(clockChangeDay(days, "America/New_York")).toBe("2026-03-08");
    expect(clockChangeDay(days, "America/Sao_Paulo")).toBeNull();
  });
});
