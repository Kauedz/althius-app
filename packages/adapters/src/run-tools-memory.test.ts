import { describe, expect, it, vi } from "vitest";
import { memoryTools } from "./run-tools-memory.js";

function run(query: unknown, search: ReturnType<typeof vi.fn>) {
  const finish = vi.fn((value: unknown) => value);
  const ctx = { deps: { memory: { search } }, bot: { id: "bot-1" }, context: { spaceId: "s" } };
  const call = { name: "search_memory", args: { query }, finish };
  return memoryTools.search_memory!(ctx as never, call as never);
}

describe("search_memory", () => {
  it("searches the bot's own notes and the shared ones, best match first", async () => {
    const search = vi.fn(async ({ scope }: { scope: string }) =>
      scope === "bot"
        ? [{ path: "bot.md", snippet: "own", score: 1 }]
        : [{ path: "vault/offer.md", snippet: "shared", score: 3 }],
    );

    const result = await run("offer", search);

    expect(search).toHaveBeenCalledWith(
      { query: "offer", scope: "bot", botId: "bot-1" },
      expect.anything(),
    );
    expect(search).toHaveBeenCalledWith({ query: "offer", scope: "user" }, expect.anything());
    expect(result).toEqual({
      results: [
        { path: "vault/offer.md", snippet: "shared", score: 3 },
        { path: "bot.md", snippet: "own", score: 1 },
      ],
    });
  });

  it("refuses an empty query without searching", async () => {
    const search = vi.fn();
    expect(await run("  ", search)).toEqual({ error: "query is required" });
    expect(search).not.toHaveBeenCalled();
  });
});
