import { describe, expect, it } from "vitest";
import { addBusinessDays, nextStepOf } from "./sequences.js";

// 2026-10-30 is a Friday and 2026-10-31 a Saturday.
const FRIDAY = "2026-10-30T12:00:00.000Z";
const step = (
  order: number,
  delayDays: number,
  status: "pending" | "sent" | "skipped" = "pending",
  sentAt: string | null = null,
) => ({ order, delayDays, status, sentAt });

describe("addBusinessDays", () => {
  it("adds business days, skipping the weekend", () => {
    expect(addBusinessDays(FRIDAY, 1)).toBe("2026-11-02T12:00:00.000Z");
    expect(addBusinessDays(FRIDAY, 3)).toBe("2026-11-04T12:00:00.000Z");
    expect(addBusinessDays(FRIDAY, 5)).toBe("2026-11-06T12:00:00.000Z");
  });

  it("counts from a weekend as if it were the next working day", () => {
    expect(addBusinessDays("2026-10-31T12:00:00.000Z", 1)).toBe("2026-11-02T12:00:00.000Z");
  });

  it("adds nothing for no wait", () => {
    expect(addBusinessDays(FRIDAY, 0)).toBe(FRIDAY);
  });
});

describe("nextStepOf", () => {
  it("makes the first step due at approval plus its wait", () => {
    expect(
      nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 0), step(2, 3)] }),
    ).toEqual({ order: 1, dueAt: FRIDAY });
    expect(nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 2)] })).toEqual({
      order: 1,
      dueAt: "2026-11-03T12:00:00.000Z",
    });
  });

  it("bases the next step on the last one sent", () => {
    expect(
      nextStepOf({
        status: "active",
        approvedAt: FRIDAY,
        steps: [step(1, 0, "sent", "2026-11-02T09:00:00.000Z"), step(2, 3)],
      }),
    ).toEqual({ order: 2, dueAt: "2026-11-05T09:00:00.000Z" });
  });

  it("has no next step unless active, approved and with something left", () => {
    const steps = [step(1, 0)];
    expect(nextStepOf({ status: "proposed", approvedAt: null, steps })).toBeNull();
    expect(nextStepOf({ status: "paused", approvedAt: FRIDAY, steps })).toBeNull();
    expect(nextStepOf({ status: "ended", approvedAt: FRIDAY, steps })).toBeNull();
    expect(nextStepOf({ status: "active", approvedAt: null, steps })).toBeNull();
    expect(
      nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 0, "sent", FRIDAY)] }),
    ).toBeNull();
  });
});
