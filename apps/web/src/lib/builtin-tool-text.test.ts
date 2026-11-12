import {
  BUILTIN_TOOL_CATEGORIES,
  BUILTIN_TOOL_NAMES,
  listedBuiltinToolsByCategory,
} from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { builtinToolCategoryName, builtinToolText } from "./builtin-tool-text";

describe("the words for the bot's tools", () => {
  it("gives every tool a name, and the ones a person sees a name that is not their id", () => {
    for (const name of BUILTIN_TOOL_NAMES) {
      const text = builtinToolText(name);
      expect(text.name.length).toBeGreaterThan(0);
      expect(text.name).not.toContain("_");
    }
    for (const { tools } of listedBuiltinToolsByCategory()) {
      for (const name of tools) {
        expect(builtinToolText(name).name.toLowerCase()).not.toBe(name.replaceAll("_", " "));
      }
    }
  });

  it("explains each tool a person can switch, in a line", () => {
    for (const { tools } of listedBuiltinToolsByCategory()) {
      for (const name of tools) expect(builtinToolText(name).about?.length).toBeGreaterThan(0);
    }
  });

  it("names every category, and lists no tool twice", () => {
    for (const category of BUILTIN_TOOL_CATEGORIES)
      expect(builtinToolCategoryName(category).length).toBeGreaterThan(0);
    const names = listedBuiltinToolsByCategory().flatMap(({ tools }) =>
      tools.map((tool) => builtinToolText(tool).name),
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it("makes a name that is not a built-in tool readable", () => {
    expect(builtinToolText("GMAIL_SEND_EMAIL").name).not.toContain("_");
  });
});
