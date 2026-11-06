import { describe, expect, it } from "vitest";
import {
  clampWindow,
  DEFAULT_SCHEDULE,
  isSendTime,
  projectStepSchedules,
  SequenceScheduleSchema,
  sentOnLocalDay,
} from "./sequence-schedule.js";

// 2026-11-02 is a Monday. São Paulo is UTC-3 all year.
const at = (iso: string) => new Date(iso);

describe("clampWindow", () => {
  it("pulls a stored window that reaches into the night back to the allowed hours", () => {
    expect(clampWindow("05:00", "23:30")).toEqual({ windowStart: "07:00", windowEnd: "22:00" });
    expect(clampWindow("09:00", "17:00")).toEqual({ windowStart: "09:00", windowEnd: "17:00" });
  });

  it("leaves a window that falls wholly in the night with no hours at all", () => {
    expect(clampWindow("22:30", "23:30")).toBeNull();
    expect(clampWindow("01:00", "06:00")).toBeNull();
  });
});

describe("DEFAULT_SCHEDULE", () => {
  it("is the prototype's: São Paulo, Monday to Friday, 09:00 to 17:00, 3 a day, 30 minutes apart", () => {
    expect(DEFAULT_SCHEDULE).toEqual({
      timezone: "America/Sao_Paulo",
      days: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "17:00",
      dailyLimit: 3,
      intervalMinutes: 30,
      sendOnHolidays: false,
    });
    expect(SequenceScheduleSchema.safeParse(DEFAULT_SCHEDULE).success).toBe(true);
  });
});

describe("SequenceScheduleSchema", () => {
  const base = { ...DEFAULT_SCHEDULE };

  it("never lets a sequence send in the night: not before 07:00 and not at or after 22:00", () => {
    const parse = (windowStart: string, windowEnd: string) =>
      SequenceScheduleSchema.safeParse({ ...base, windowStart, windowEnd }).success;
    expect(parse("06:59", "17:00")).toBe(false);
    expect(parse("09:00", "22:01")).toBe(false);
    expect(parse("00:00", "23:59")).toBe(false);
    expect(parse("07:00", "22:00")).toBe(true);
    expect(parse("08:00", "21:00")).toBe(true);
  });

  it("does not send on holidays unless the sequence says so", () => {
    const { sendOnHolidays: _omit, ...withoutIt } = base;
    expect(SequenceScheduleSchema.parse(withoutIt).sendOnHolidays).toBe(false);
    expect(SequenceScheduleSchema.parse({ ...base, sendOnHolidays: true }).sendOnHolidays).toBe(
      true,
    );
  });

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

describe("projectStepSchedules", () => {
  it("projects step times respecting the schedule window and business days", () => {
    // 2026-11-02 is Monday. 13:00 UTC = 10:00 in SP.
    const now = at("2026-11-02T13:00:00Z");
    const steps = [
      { order: 1, delayDays: 0, status: "pending" },
      { order: 2, delayDays: 0, status: "pending" },
      { order: 3, delayDays: 2, status: "pending" },
    ];
    const projected = projectStepSchedules({
      schedule: DEFAULT_SCHEDULE,
      steps,
      now,
    });
    expect(projected).toHaveLength(3);
    // Step 1: Monday at 10:00 (now)
    expect(projected[0]?.day).toBe("2026-11-02");
    expect(projected[0]?.time).toBe("10:00");
    // Step 2: Monday at 10:30 (interval 30 min)
    expect(projected[1]?.day).toBe("2026-11-02");
    expect(projected[1]?.time).toBe("10:30");
    // Step 3: +2 schedule days from Monday = Wednesday at 09:00
    expect(projected[2]?.day).toBe("2026-11-04");
    expect(projected[2]?.time).toBe("09:00");
  });

  it("preserves already sent steps with their actual sentAt", () => {
    const now = at("2026-11-04T13:00:00Z"); // Wednesday
    const steps = [
      { order: 1, delayDays: 0, status: "sent", sentAt: "2026-11-02T13:00:00Z" },
      { order: 2, delayDays: 1, status: "pending" },
    ];
    const projected = projectStepSchedules({
      schedule: DEFAULT_SCHEDULE,
      steps,
      now,
    });
    expect(projected[0]?.status).toBe("sent");
    expect(projected[0]?.day).toBe("2026-11-02");
    expect(projected[0]?.time).toBe("10:00");
    // Step 2: 1 day after step 1 (Monday) = Tuesday 2026-11-03 at 09:00
    expect(projected[1]?.status).toBe("pending");
    expect(projected[1]?.day).toBe("2026-11-03");
    expect(projected[1]?.time).toBe("09:00");
  });
});
