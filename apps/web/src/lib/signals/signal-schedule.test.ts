import { describe, expect, it } from "vitest";
import { DEFAULT_SIGNAL_SCHEDULE, signalScheduleCron } from "./signal-schedule";

describe("the cron of a signal schedule", () => {
  it("runs business days at 09:00 unless told otherwise", () => {
    expect(signalScheduleCron(DEFAULT_SIGNAL_SCHEDULE)).toBe("0 9 * * 1-5");
  });

  it("runs every day at the chosen time", () => {
    expect(
      signalScheduleCron({ ...DEFAULT_SIGNAL_SCHEDULE, frequency: "daily", time: "17:30" }),
    ).toBe("30 17 * * *");
  });

  it("runs weekly on the chosen days, sorted, and on Monday when none is chosen", () => {
    const weekly = { ...DEFAULT_SIGNAL_SCHEDULE, frequency: "weekly" as const };
    expect(signalScheduleCron({ ...weekly, weekdays: [5, 2, 2] })).toBe("0 9 * * 2,5");
    expect(signalScheduleCron({ ...weekly, weekdays: [] })).toBe("0 9 * * 1");
  });

  it("runs monthly on a day every month has", () => {
    const monthly = { ...DEFAULT_SIGNAL_SCHEDULE, frequency: "monthly" as const };
    expect(signalScheduleCron({ ...monthly, monthDay: 15, time: "08:05" })).toBe("5 8 15 * *");
    expect(signalScheduleCron({ ...monthly, monthDay: 31 })).toBe("0 9 28 * *");
  });

  it("falls back to 09:00 for a time that is not a clock", () => {
    expect(signalScheduleCron({ ...DEFAULT_SIGNAL_SCHEDULE, time: "25:99" })).toBe("0 9 * * 1-5");
  });
});
