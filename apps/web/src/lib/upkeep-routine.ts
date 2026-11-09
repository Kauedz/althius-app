/** A maintenance routine is a scheduled routine of the main bot whose name starts like this. */
export const UPKEEP_ROUTINE_NAME = "Upkeep · Memory";

/** Mondays at nine, in the person's own time zone. */
export const UPKEEP_CRON = "0 9 * * 1";

export const UPKEEP_PROMPT =
  "Do the Memory upkeep skill: condense overlapping or stale notes into summaries, leave the vault and every original note untouched, and tell me what you wrote. Then review the company profile in vault/company.md against what this week showed: do not edit it, tell me what you would add, change or remove, and wait for my answer.";

export type UpkeepPlan =
  | { kind: "none" }
  | { kind: "create"; botId: string }
  | { kind: "update"; routineId: string; active: boolean };

/** What turning the weekly upkeep on or off asks of the server, given the main bot and any routine it already has. */
export function planUpkeep(
  state: { botId?: string; routine?: { id: string; active: boolean } },
  wantActive: boolean,
): UpkeepPlan {
  if (!state.botId) return { kind: "none" };
  if (!state.routine) return wantActive ? { kind: "create", botId: state.botId } : { kind: "none" };
  if (state.routine.active === wantActive) return { kind: "none" };
  return { kind: "update", routineId: state.routine.id, active: wantActive };
}

export function upkeepRoutineInput(botId: string, timezone: string) {
  return {
    botId,
    name: UPKEEP_ROUTINE_NAME,
    prompt: UPKEEP_PROMPT,
    crons: [UPKEEP_CRON],
    timezone,
    active: true,
    notify: false,
  };
}
