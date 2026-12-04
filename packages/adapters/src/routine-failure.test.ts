import { describe, expect, it } from "vitest";
import { RoutineReportedFailure, routineFailureReason } from "./routine-failure.js";

describe("routine reported failure", () => {
  it("cleans the reason and refuses an empty one", () => {
    expect(routineFailureReason("  CRM  login\nexpired ")).toBe("CRM login expired");
    expect(routineFailureReason("   ")).toBeUndefined();
    expect(routineFailureReason(42)).toBeUndefined();
    expect(routineFailureReason("x".repeat(400))).toHaveLength(300);
  });

  it("reads as a plain failure message for the owner", () => {
    const error = new RoutineReportedFailure("the LinkedIn session expired");
    expect(error.message).toBe("The routine could not finish: the LinkedIn session expired");
    expect(error.name).toBe("RoutineReportedFailure");
  });
});
