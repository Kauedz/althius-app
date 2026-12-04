import { describe, expect, it } from "vitest";
import { INSTRUCTION_PRECEDENCE_RULE, responseStyleOpening } from "./agent-conduct.js";
import { REVENUE_SPECIALIST_INSTRUCTION, userTurnInstructions } from "./run-instructions.js";

describe("run-instructions modular builders", () => {
  it("preserves stable ordering and vault/brand.md guidance", () => {
    expect(REVENUE_SPECIALIST_INSTRUCTION).toContain("vault/brand.md");
    const out = userTurnInstructions({
      botInstructions: "Bot role",
      groupContext: undefined,
      messagingContext: undefined,
      redactedMemoryContext: "mem",
      redactedScratchpadContext: "pad",
      redactedTicketContext: undefined,
      hasHistoricalContext: false,
      historyRetrievalEnabled: false,
      computerInstruction: "Comp",
      pageBrowserAllowed: false,
      workspaceInstruction: "WS",
      agentEnvironmentInstruction: undefined,
      botDirectory: undefined,
      pluginLine: undefined,
      agentSkillsLine: undefined,
      taughtSkillsLine: undefined,
      replyGuidance: "Reply",
    });
    expect(out[0]).toBe("Bot role");
    expect(out[1]).toBe(responseStyleOpening());
    expect(out[2]).toBe(INSTRUCTION_PRECEDENCE_RULE);
    expect(out[3]).toBeUndefined();
    expect(out).toContain("Reply");
    expect(out).toContain("pad");
    expect(out.indexOf("Reply")).toBeLessThan(out.indexOf("pad"));
  });
});
