import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./client.js";
import { listPendingApprovals } from "./pending-approvals.js";

const ask = (overrides: Record<string, unknown> = {}) => ({
  kind: "ask",
  text: "Review before web_fetch",
  approvalEffectId: "effect-1",
  status: "pending",
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
  ...overrides,
});

function prismaWith(runs: unknown[], messages: unknown[]) {
  const findRuns = vi.fn().mockResolvedValue(runs);
  const findMessages = vi.fn().mockResolvedValue(messages);
  return {
    prisma: {
      run: { findMany: findRuns },
      message: { findMany: findMessages },
    } as unknown as PrismaClient,
    findRuns,
  };
}

const run = (id: string, groupId: string | null = null) => ({
  id,
  botId: `bot-${id}`,
  bot: { name: "Orbe" },
  thread: { groupId },
});

describe("listPendingApprovals", () => {
  it("gives each waiting run its pending approval, from any chat, with where to answer it", async () => {
    const { prisma, findRuns } = prismaWith(
      [run("run-1"), run("run-2", "group-1")],
      [
        { id: "m1", runId: "run-1", blocks: [ask()], createdAt: new Date("2026-10-31T10:00:00Z") },
        { id: "m2", runId: "run-2", blocks: [ask()], createdAt: new Date("2026-10-31T11:00:00Z") },
      ],
    );
    const approvals = await listPendingApprovals(prisma, { spaceId: "space-1", userId: "user-1" });
    expect(findRuns.mock.calls[0]?.[0].where).toMatchObject({
      spaceId: "space-1",
      userId: "user-1",
      status: "waiting_input",
    });
    expect(approvals.map((item) => [item.runId, item.messageId, item.botId, item.groupId])).toEqual(
      [
        ["run-1", "m1", "bot-run-1", null],
        ["run-2", "m2", "bot-run-2", "group-1"],
      ],
    );
  });

  it("leaves out secrets, questions and cards already answered", async () => {
    const { prisma } = prismaWith(
      [run("run-1"), run("run-2"), run("run-3")],
      [
        {
          id: "m1",
          runId: "run-1",
          blocks: [ask({ approvalEffectId: undefined, input: "secret", actions: undefined })],
          createdAt: new Date(),
        },
        { id: "m2", runId: "run-2", blocks: [ask({ status: "answered" })], createdAt: new Date() },
        {
          id: "m3",
          runId: "run-3",
          blocks: [{ kind: "ask", text: "Which one?", actions: [{ id: "a", label: "A" }] }],
          createdAt: new Date(),
        },
      ],
    );
    expect(await listPendingApprovals(prisma, { spaceId: "s", userId: "u" })).toEqual([]);
  });

  it("asks nothing of messages when no run waits", async () => {
    const { prisma } = prismaWith([], []);
    expect(await listPendingApprovals(prisma, { spaceId: "s", userId: "u" })).toEqual([]);
  });
});
