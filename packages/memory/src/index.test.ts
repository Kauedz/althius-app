import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { MarkdownMemoryStore } from "./index.js";

const context: AdapterContext = {
  operationId: "read-memory",
  traceId: "read-memory",
  spaceId: "workspace-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

describe("memory store contract shape", () => {
  it("reads the most recently updated documents first", async () => {
    const updatedAt = new Date("2026-08-16T10:00:00.000Z");
    const findMany = vi
      .fn()
      .mockResolvedValue([
        { id: "memory-1", path: "facts.md", content: "A fact", revision: 3, updatedAt },
      ]);
    const store = new MarkdownMemoryStore({ memoryDocument: { findMany } } as never);

    await expect(store.read({ scope: "bot", botId: "bot-1" }, context)).resolves.toEqual({
      documents: [
        {
          id: "memory-1",
          path: "facts.md",
          content: "A fact",
          revision: 3,
          updatedAt: updatedAt.toISOString(),
        },
      ],
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        spaceId: "workspace-1",
        userId: "user-1",
        scope: "bot",
        botId: "bot-1",
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
    });
  });

  it("removes one document by scope, bot and path inside the caller's space", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const store = new MarkdownMemoryStore({ memoryDocument: { deleteMany } } as never);
    await expect(
      store.remove(
        { id: "memory-9", scope: "bot", botId: "bot-1", path: "projects/retired.md" },
        context,
      ),
    ).resolves.toEqual({ removed: true });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "memory-9",
        spaceId: "workspace-1",
        userId: "user-1",
        scope: "bot",
        botId: "bot-1",
        path: "projects/retired.md",
      },
    });
  });

  it("returns false for a missing user document without touching bot memory", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const store = new MarkdownMemoryStore({ memoryDocument: { deleteMany } } as never);
    await expect(
      store.remove({ id: "missing", scope: "user", path: "projects/retired.md" }, context),
    ).resolves.toEqual({ removed: false });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "missing",
        spaceId: "workspace-1",
        userId: "user-1",
        scope: "user",
        botId: null,
        path: "projects/retired.md",
      },
    });
  });

  it("shares vault and proposal documents across members of the same space", async () => {
    const updatedAt = new Date("2026-08-16T10:00:00.000Z");
    const findMany = vi
      .fn()
      .mockResolvedValue([
        { id: "vault-1", path: "vault/icp.md", content: "# Shared ICP", revision: 2, updatedAt },
      ]);
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const store = new MarkdownMemoryStore({ memoryDocument: { findMany, deleteMany } } as never);

    await expect(store.read({ scope: "user" }, context)).resolves.toEqual({
      documents: [
        {
          id: "vault-1",
          path: "vault/icp.md",
          content: "# Shared ICP",
          revision: 2,
          updatedAt: updatedAt.toISOString(),
        },
      ],
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        spaceId: "workspace-1",
        scope: "user",
        OR: [
          { userId: "user-1" },
          { path: { startsWith: "vault/" } },
          { path: { startsWith: "proposals/" } },
          {
            path: {
              in: ["icp.md", "personas.md", "offer.md", "cases.md", "objections.md", "tone.md"],
            },
          },
        ],
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
    });

    await expect(
      store.remove({ id: "prop-1", scope: "user", path: "proposals/icp.md" }, context),
    ).resolves.toEqual({ removed: true });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "prop-1",
        spaceId: "workspace-1",
        scope: "user",
        botId: null,
        path: "proposals/icp.md",
      },
    });
  });
});

describe("memory search", () => {
  const docs = [
    { path: "notes/a.md", content: "We sell freight forwarding to importers in Santos." },
    { path: "vault/icp.md", content: "Ideal customer: importers with monthly container volume." },
    { path: "notes/b.md", content: "Lunch order for the team." },
  ];
  const storeWith = (rows: typeof docs) =>
    new MarkdownMemoryStore({
      memoryDocument: { findMany: vi.fn().mockResolvedValue(rows) },
    } as never);

  it("finds documents by any word of a multi-word query, best match first", async () => {
    const results = await storeWith(docs).search(
      { query: "importers container volume", scope: "all" },
      context,
    );
    expect(results.map((result) => result.path)).toEqual(["vault/icp.md", "notes/a.md"]);
    expect(results[0]!.score).toBeGreaterThan(results[1]!.score);
  });

  it("ignores case and returns nothing when no word matches", async () => {
    const store = storeWith(docs);
    expect((await store.search({ query: "FREIGHT", scope: "all" }, context)).length).toBe(1);
    expect(await store.search({ query: "zebra", scope: "all" }, context)).toEqual([]);
  });

  it("shows the part of the document around the match", async () => {
    const [result] = await storeWith([
      { path: "long.md", content: `${"x".repeat(300)} the offer is annual ${"y".repeat(300)}` },
    ]).search({ query: "offer", scope: "all" }, context);
    expect(result!.snippet).toContain("the offer is annual");
    expect(result!.snippet.length).toBeLessThan(200);
  });
});
