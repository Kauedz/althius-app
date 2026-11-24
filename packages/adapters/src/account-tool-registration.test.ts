import { BUILTIN_TOOL_NAMES } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { builtinAgentTools } from "./builtin-tools.js";
import { READ_ONLY_AGENT_TOOLS, selectBuiltinToolsForRun } from "./run-tool-selection.js";
import { taskTools } from "./run-tools-tasks.js";

const READ = [
  "account_list",
  "booking_calendar_list",
  "discovery_round_list",
  "contact_list",
  "interaction_list",
  "sequence_list",
];
const WRITE = [
  "account_create",
  "booking_calendar_create",
  "discovery_propose",
  "discovery_round_create",
  "discovery_round_run",
  "discovery_search",
  "account_update",
  "contact_add",
  "committee_find",
  "committee_partners",
  "company_profile_set",
  "signal_add",
  "interaction_add",
  "account_mark_in_crm",
  "sequence_propose",
  "message_send",
  "accounts_export",
  "accounts_import",
  "account_next_step",
];

describe("account tools", () => {
  it.each([...READ, ...WRITE])("offers %s to the bot with a handler", (name) => {
    expect(builtinAgentTools.some((tool) => tool.name === name)).toBe(true);
    expect(BUILTIN_TOOL_NAMES).toContain(name);
    expect(typeof taskTools[name as keyof typeof taskTools]).toBe("function");
  });

  it("counts only the listing tools as read-only", () => {
    for (const name of READ) expect(READ_ONLY_AGENT_TOOLS.has(name)).toBe(true);
    for (const name of WRITE) expect(READ_ONLY_AGENT_TOOLS.has(name)).toBe(false);
  });

  it("keeps In CRM out of every stage a bot can choose", () => {
    const stageEnum = (name: string): string[] => {
      const tool = builtinAgentTools.find((candidate) => candidate.name === name);
      if (!tool) throw new Error(`${name} is not registered`);
      return (tool.inputSchema as { properties: { stage: { enum: string[] } } }).properties.stage
        .enum;
    };
    expect(stageEnum("account_create")).not.toContain("in_crm");
    expect(stageEnum("account_update")).not.toContain("in_crm");
    // Listing may ask for the accounts already In CRM.
    expect(stageEnum("account_list")).toContain("in_crm");
  });

  it("exposes booking calendar tools by default (Hub enabled) and hides them when agendaEnabled is false", () => {
    const offeredDefault = selectBuiltinToolsForRun({
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
    }).map((tool) => tool.name);
    expect(offeredDefault).toContain("booking_calendar_list");
    expect(offeredDefault).toContain("booking_calendar_create");

    const offeredDisabled = selectBuiltinToolsForRun({
      agendaEnabled: false,
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
    }).map((tool) => tool.name);
    expect(offeredDisabled).not.toContain("booking_calendar_list");
    expect(offeredDisabled).not.toContain("booking_calendar_create");
  });
});
