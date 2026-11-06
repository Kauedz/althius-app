import { describe, expect, it } from "vitest";
import { scheduleOf } from "./sequences.js";

const row = {
  timezone: "America/Sao_Paulo",
  sendDays: [1, 2, 3, 4, 5],
  windowStart: "09:00",
  windowEnd: "17:00",
  dailyLimit: 3,
  intervalMinutes: 30,
  sendOnHolidays: false,
};

describe("scheduleOf", () => {
  it("carries the schedule of the sequence, holidays included", () => {
    expect(scheduleOf({ ...row, sendOnHolidays: true })).toEqual({
      timezone: "America/Sao_Paulo",
      days: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "17:00",
      dailyLimit: 3,
      intervalMinutes: 30,
      sendOnHolidays: true,
    });
  });

  it("cuts a window stored before nights were blocked back to 07:00 to 22:00", () => {
    expect(scheduleOf({ ...row, windowStart: "05:00", windowEnd: "23:30" })).toMatchObject({
      windowStart: "07:00",
      windowEnd: "22:00",
    });
  });

  it("falls back to the default hours for a stored window that fell wholly in the night", () => {
    expect(scheduleOf({ ...row, windowStart: "23:00", windowEnd: "23:50" })).toMatchObject({
      windowStart: "09:00",
      windowEnd: "17:00",
    });
  });
});
