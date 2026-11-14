import { describe, expect, it } from "vitest";
import { GUEST_TOOL_NAMES, selectBuiltinToolsForRun } from "./run-tool-selection.js";
import { sharedGroupTurnNote, withAuthorName } from "./shared-group-turn.js";

const baseOptions = {
  graphicalToolsAllowed: true,
  pageBrowserAllowed: true,
  groupId: "group-1",
  trigger: "user",
  semanticMemoryEnabled: true,
  semanticMemoryForgets: true,
  messagingChannelRun: false,
  ticketBoardEnabled: true,
  historyRetrievalEnabled: true,
  fleetManagement: true,
  followUpFromUser: true,
  cloudAgentEnabled: true,
  mediaImagesEnabled: true,
  mediaVideoEnabled: true,
  paymentWalletEnabled: true,
};

const names = (guestRun: boolean) =>
  selectBuiltinToolsForRun({ ...baseOptions, guestRun }).map((tool) => tool.name);

describe("a bot answering a person who is not its owner", () => {
  it("offers only what needs none of the owner's things", () => {
    const offered = names(true);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((name) => GUEST_TOOL_NAMES.has(name))).toBe(true);
  });

  it.each([
    "shell",
    "computer_observe",
    "read_file",
    "write_file",
    "computer_act",
    "browser_navigate",
    "remember",
    "recall_memory",
    "save_shared_memory",
    "list_secrets",
    "request_secret",
    "scratchpad_add",
    "schedule_create",
    "spawn_bot",
    "update_bot",
    "message_user",
    "search_history",
    "request_purchase",
    "account_list",
  ])("never offers %s", (tool) => {
    expect(names(true)).not.toContain(tool);
  });

  it("leaves the owner's own turns with every tool they have", () => {
    const owner = names(false);
    for (const tool of ["computer_act", "read_file", "remember", "schedule_create", "web_search"]) {
      expect(owner).toContain(tool);
    }
  });
});

describe("what a bot is told in a group shared by several people", () => {
  it("names the person it answers and puts names in front of messages", () => {
    expect(withAuthorName("lunch?", "Ana")).toBe("Ana: lunch?");
    expect(withAuthorName("lunch?", undefined)).toBe("lunch?");
    expect(sharedGroupTurnNote({ guest: false, personName: "Ana" })).toContain("is Ana");
  });

  it("tells a guest bot that the owner's things are out of reach", () => {
    const note = sharedGroupTurnNote({ guest: true, personName: "Ana" });
    expect(note).toContain("not your owner");
    expect(note).toContain("computer, files, memory, secrets");
    expect(sharedGroupTurnNote({ guest: false, personName: "Ana" })).not.toContain("guest");
  });
});
