import { describe, expect, it } from "vitest";
import {
  BUILTIN_TOOL_CATALOG,
  BUILTIN_TOOL_CATEGORIES,
  DEFAULT_DISABLED_BUILTIN_TOOLS,
  effectiveDisabledBuiltinTools,
  HIDDEN_BUILTIN_TOOLS,
  listedBuiltinToolsByCategory,
  REMOVED_BUILTIN_TOOLS,
} from "./builtin-tool-catalog.js";
import { BUILTIN_TOOL_NAMES, DisabledBuiltinToolsSchema } from "./builtin-tools.js";

describe("the built-in tool catalog", () => {
  it("places every tool the bot can have, and nothing else", () => {
    expect(Object.keys(BUILTIN_TOOL_CATALOG).sort()).toEqual([...BUILTIN_TOOL_NAMES].sort());
    for (const entry of Object.values(BUILTIN_TOOL_CATALOG)) {
      expect(BUILTIN_TOOL_CATEGORIES).toContain(entry.category);
    }
  });

  it("starts a new bot with the tools that are off by default, and none of the bot's own plumbing", () => {
    expect(DEFAULT_DISABLED_BUILTIN_TOOLS).toContain("spawn_bot");
    expect(DEFAULT_DISABLED_BUILTIN_TOOLS).toContain("request_secret");
    expect(DEFAULT_DISABLED_BUILTIN_TOOLS).not.toContain("discovery_search");
    expect(DEFAULT_DISABLED_BUILTIN_TOOLS).not.toContain("web_search");
    for (const name of DEFAULT_DISABLED_BUILTIN_TOOLS) {
      expect(HIDDEN_BUILTIN_TOOLS.has(name)).toBe(false);
      expect(REMOVED_BUILTIN_TOOLS.has(name)).toBe(false);
    }
    // What a new bot is created with passes the check on a bot's settings.
    expect(DisabledBuiltinToolsSchema.safeParse([...DEFAULT_DISABLED_BUILTIN_TOOLS]).success).toBe(
      true,
    );
  });

  it("never offers a removed tool, whatever the bot's settings say", () => {
    expect(REMOVED_BUILTIN_TOOLS.has("shell")).toBe(true);
    expect(REMOVED_BUILTIN_TOOLS.has("request_purchase")).toBe(true);
    const effective = effectiveDisabledBuiltinTools(new Set());
    for (const name of REMOVED_BUILTIN_TOOLS) expect(effective.has(name)).toBe(true);
  });

  it("keeps a hidden tool on even when the bot's settings switch it off", () => {
    expect(HIDDEN_BUILTIN_TOOLS.has("ask_user")).toBe(true);
    expect(HIDDEN_BUILTIN_TOOLS.has("update_bot")).toBe(true);
    const effective = effectiveDisabledBuiltinTools(
      new Set(["ask_user", "update_bot", "web_search"]),
    );
    expect(effective.has("ask_user")).toBe(false);
    expect(effective.has("update_bot")).toBe(false);
    expect(effective.has("web_search")).toBe(true);
  });

  it("lists only the tools a person can switch, grouped, and none twice", () => {
    const groups = listedBuiltinToolsByCategory();
    const listed = groups.flatMap((group) => group.tools);
    expect(new Set(listed).size).toBe(listed.length);
    for (const name of listed) {
      expect(HIDDEN_BUILTIN_TOOLS.has(name)).toBe(false);
      expect(REMOVED_BUILTIN_TOOLS.has(name)).toBe(false);
    }
    expect(listed).toContain("discovery_search");
    expect(listed).not.toContain("shell");
    expect(listed).not.toContain("ask_user");
  });
});
