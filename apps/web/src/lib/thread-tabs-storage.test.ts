import { describe, expect, it } from "vitest";
import { readThreadTabs, writeThreadTabs } from "./thread-tabs-storage";

function memoryStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set("althius:thread-tabs:v1", initial);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("thread tabs storage (OpenBot thread-tabs-storage)", () => {
  it("round-trips tabs per space and bot", () => {
    const storage = memoryStorage();
    writeThreadTabs({ s: { bot: { open: ["a", "b"], active: "b", side: [] } } }, storage);
    expect(readThreadTabs(storage)).toEqual({
      s: { bot: { open: ["a", "b"], active: "b", side: [] } },
    });
  });

  it("drops broken entries, duplicates and empty bots", () => {
    const storage = memoryStorage(
      JSON.stringify({
        s: {
          bot: { open: ["a", "a", "", 3, "b"], active: "a", side: [] },
          empty: { open: [], active: null, side: [] },
          broken: "nope",
        },
      }),
    );
    expect(readThreadTabs(storage)).toEqual({
      s: { bot: { open: ["a", "b"], active: "a", side: [] } },
    });
  });

  it("reads nothing from invalid JSON", () => {
    expect(readThreadTabs(memoryStorage("{"))).toEqual({});
  });
});
