import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCHEDULE,
  isSendTime,
  SequenceScheduleSchema,
  sentOnLocalDay,
} from "./sequence-schedule.js";

// 2026-11-02 is a Monday. São Paulo is UTC-3 all year.
const at = (iso: string) => new Date(iso);

describe("DEFAULT_SCHEDULE", () => {
  it("is the prototype's: São Paulo, Monday to Friday, 09:00 to 17:00, 3 a day, 30 minutes apart", () => {
    expect(DEFAULT_SCHEDULE).toEqual({
      timezone: "America/Sao_Paulo",
      days: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "17:00",
      dailyLimit: 3,
      intervalMinutes: 30,
    });
    expect(SequenceScheduleSchema.safeParse(DEFAULT_SCHEDULE).success).toBe(true);
  });
});

describe("SequenceScheduleSchema", () => {
  const base = { ...DEFAULT_SCHEDULE };

  it("refuses a window that ends before it starts or is empty", () => {
    expect(
      SequenceScheduleSchema.safeParse({ ...base, windowStart: "17:00", windowEnd: "09:00" })
        .success,
    ).toBe(false);
    expect(
      SequenceScheduleSchema.safeParse({ ...base, windowStart: "09:00", windowEnd: "09:00" })
        .success,
    ).toBe(false);
  });

  it("refuses a time that is not HH:MM", () => {
    expect(SequenceScheduleSchema.safeParse({ ...base, windowStart: "9am" }).success).toBe(false);
    expect(SequenceScheduleSchema.safeParse({ ...base, windowEnd: "25:00" }).success).toBe(false);
  });

  it("refuses an unknown time zone, no days, a day that does not exist and a limit of zero", () => {
    expect(SequenceScheduleSchema.safeParse({ ...base, timezone: "Mars/Olympus" }).success).toBe(
      false,
    );
    expect(SequenceScheduleSchema.safeParse({ ...base, days: [] }).success).toBe(false);
    expect(SequenceScheduleSchema.safeParse({ ...base, days: [0] }).success).toBe(false);
    expect(SequenceScheduleSchema.safeParse({ ...base, dailyLimit: 0 }).success).toBe(false);
  });

  it("keeps the days sorted and without repeats", () => {
    expect(SequenceScheduleSchema.parse({ ...base, days: [5, 1, 5, 3] }).days).toEqual([1, 3, 5]);
  });
});

describe("isSendTime", () => {
  it("is true inside the window of a chosen day, in the sequence's own time zone", () => {
    // Monday 10:00 in São Paulo is 13:00 UTC.
    expect(isSendTime(at("2026-11-02T13:00:00Z"), DEFAULT_SCHEDULE)).toBe(true);
  });

  it("includes the start and leaves out the end", () => {
    expect(isSendTime(at("2026-11-02T12:00:00Z"), DEFAULT_SCHEDULE)).toBe(true); // 09:00
    expect(isSendTime(at("2026-11-02T19:59:00Z"), DEFAULT_SCHEDULE)).toBe(true); // 16:59
    expect(isSendTime(at("2026-11-02T20:00:00Z"), DEFAULT_SCHEDULE)).toBe(false); // 17:00
    expect(isSendTime(at("2026-11-02T11:59:00Z"), DEFAULT_SCHEDULE)).toBe(false); // 08:59
  });

  it("is false on a day that was not chosen, such as a weekend", () => {
    expect(isSendTime(at("2026-11-07T15:00:00Z"), DEFAULT_SCHEDULE)).toBe(false); // Saturday
    expect(isSendTime(at("2026-11-08T15:00:00Z"), DEFAULT_SCHEDULE)).toBe(false); // Sunday
  });

  it("uses the local day, not the UTC one", () => {
    // Monday 23:00 in São Paulo is already Tuesday 02:00 UTC: outside the window either way, but the day is Monday.
    const lateMonday = { ...DEFAULT_SCHEDULE, windowStart: "22:00", windowEnd: "23:59", days: [1] };
    expect(isSendTime(at("2026-11-03T02:00:00Z"), lateMonday)).toBe(true);
    expect(isSendTime(at("2026-11-03T02:00:00Z"), { ...lateMonday, days: [2] })).toBe(false);
  });
});

describe("sentOnLocalDay", () => {
  it("counts the sends on the same local day as now", () => {
    const now = at("2026-11-02T18:00:00Z"); // Monday 15:00 in São Paulo
    const sent = [
      at("2026-11-02T12:30:00Z"), // Monday 09:30
      at("2026-11-02T15:00:00Z"), // Monday 12:00
      at("2026-11-03T02:30:00Z"), // Monday 23:30 local, Tuesday in UTC
      at("2026-11-01T20:00:00Z"), // Sunday 17:00
      at("2026-11-03T12:00:00Z"), // Tuesday 09:00
    ];
    expect(sentOnLocalDay(sent, now, "America/Sao_Paulo")).toBe(3);
  });
});
