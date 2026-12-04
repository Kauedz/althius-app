// Ported from OpenBot's routine_report_failure (src/backend/agent/routine-quiet-runs.ts):
// a routine that cannot do its job says so on purpose, instead of ending with a
// prose apology that reads like a normal result.

export const ROUTINE_REPORT_FAILURE_TOOL = "routine_report_failure";

const MAX_REASON_LENGTH = 300;

/** Thrown at the end of a routine turn that called routine_report_failure; the run ends as failed. */
export class RoutineReportedFailure extends Error {
  constructor(reason: string) {
    super(`The routine could not finish: ${reason}`);
    this.name = "RoutineReportedFailure";
  }
}

/** The reason as the owner will read it, or undefined when there is none. */
export function routineFailureReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reason = value.replace(/\s+/g, " ").trim();
  if (!reason) return undefined;
  return reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH - 1)}…` : reason;
}
