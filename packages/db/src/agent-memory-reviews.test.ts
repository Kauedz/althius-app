import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  advanceMemoryReview,
  recordMemoryReviewTurn,
  takePendingSkillSuggestion,
} from "./agent-memory-reviews.js";

describe("agent memory reviews", () => {
  it("migration creates the table with Postgres RLS tenant + system policies", () => {
    const sql = readFileSync(
      resolve(__dirname, "../prisma/migrations/20270119000000_agent_memory_reviews/migration.sql"),
      "utf8",
    );
    const table = "agent_memory_reviews";
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
    expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
    expect(sql).toContain(`CREATE POLICY "${table}_tenant" ON "${table}"`);
    expect(sql).toContain(`CREATE POLICY "${table}_system" ON "${table}"`);
    expect(sql).not.toMatch(/DROP TABLE|ALTER TABLE "(?!agent_memory_reviews)/);
  });

  it("counts a turn per thread", async () => {
    const upsert = vi.fn(async () => ({ pendingTurns: 1, reviewedUpToSeq: -1 }));
    const state = await recordMemoryReviewTurn({ agentMemoryReview: { upsert } } as never, {
      spaceId: "s1",
      botId: "b1",
      userId: "u1",
      threadId: "t1",
    });
    expect(state.pendingTurns).toBe(1);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { threadId: "t1" },
        update: { pendingTurns: { increment: 1 } },
      }),
    );
  });

  it("moves the cursor only from where the review started", async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }));
    const moved = await advanceMemoryReview({ agentMemoryReview: { updateMany } } as never, {
      threadId: "t1",
      fromSeq: 4,
      toSeq: 9,
      changes: [],
    });
    expect(moved).toBe(false);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { threadId: "t1", reviewedUpToSeq: 4 } }),
    );
  });

  it("hands out a skill suggestion once", async () => {
    let stored: string | null = '{"name":"x"}';
    const prisma = {
      agentMemoryReview: {
        findUnique: vi.fn(async () => ({ pendingSkillSuggestion: stored })),
        updateMany: vi.fn(async () => {
          const had = stored !== null;
          stored = null;
          return { count: had ? 1 : 0 };
        }),
      },
    } as never;
    expect(await takePendingSkillSuggestion(prisma, "t1")).toBe('{"name":"x"}');
    expect(await takePendingSkillSuggestion(prisma, "t1")).toBeNull();
  });
});
