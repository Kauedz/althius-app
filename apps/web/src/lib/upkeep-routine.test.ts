import { describe, expect, it } from "vitest";
import {
  planUpkeep,
  UPKEEP_CRON,
  UPKEEP_PROMPT,
  UPKEEP_ROUTINE_NAME,
  upkeepRoutineInput,
} from "./upkeep-routine";

describe("planUpkeep", () => {
  it("creates the routine on the main bot the first time it is turned on", () => {
    expect(planUpkeep({ botId: "orb" }, true)).toEqual({ kind: "create", botId: "orb" });
  });

  it("resumes or pauses the routine it already has", () => {
    expect(planUpkeep({ botId: "orb", routine: { id: "r1", active: false } }, true)).toEqual({
      kind: "update",
      routineId: "r1",
      active: true,
    });
    expect(planUpkeep({ botId: "orb", routine: { id: "r1", active: true } }, false)).toEqual({
      kind: "update",
      routineId: "r1",
      active: false,
    });
  });

  it("does nothing when it is already as asked, or when there is no main bot", () => {
    expect(planUpkeep({ botId: "orb", routine: { id: "r1", active: true } }, true)).toEqual({
      kind: "none",
    });
    expect(planUpkeep({ botId: "orb" }, false)).toEqual({ kind: "none" });
    expect(planUpkeep({}, true)).toEqual({ kind: "none" });
  });
});

describe("the upkeep routine", () => {
  it("runs weekly, on Monday morning, and sends the bot to the memory upkeep skill", () => {
    const input = upkeepRoutineInput("orb", "America/Sao_Paulo");
    expect(input).toMatchObject({
      botId: "orb",
      name: UPKEEP_ROUTINE_NAME,
      crons: [UPKEEP_CRON],
      timezone: "America/Sao_Paulo",
      active: true,
    });
    expect(UPKEEP_CRON).toBe("0 9 * * 1");
    expect(input.prompt).toContain("Memory upkeep");
  });

  it("has the bot review the company profile each week, and only tell the person what it would change", () => {
    expect(UPKEEP_PROMPT).toContain("company profile");
    expect(UPKEEP_PROMPT).toContain("do not edit it");
  });
});
