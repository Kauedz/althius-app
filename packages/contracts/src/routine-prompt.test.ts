import { describe, expect, it } from "vitest";
import { packRoutinePrompt, unpackRoutinePrompt } from "./routine-prompt.js";

describe("routine prompt pack/unpack", () => {
  it("keeps a prompt without agentContext unchanged", () => {
    expect(packRoutinePrompt("Watch openings")).toBe("Watch openings");
    expect(unpackRoutinePrompt("Watch openings")).toEqual({ text: "Watch openings" });
  });

  it("hides agentContext from the visible text and restores it for the model", () => {
    const packed = packRoutinePrompt(
      "Watch openings for my accounts.",
      "Use signal_add with accountId.",
    );
    expect(packed).toContain("Watch openings for my accounts.");
    expect(packed).toContain("signal_add");
    expect(unpackRoutinePrompt(packed)).toEqual({
      text: "Watch openings for my accounts.",
      agentContext: "Use signal_add with accountId.",
    });
  });
});
