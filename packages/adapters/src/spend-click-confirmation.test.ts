import { toolConfirmsSpend, toolRequiresExplicitApproval } from "@althius/core";
import { issueSpendConfirmation } from "@althius/db";
import { describe, expect, it } from "vitest";
import { applyClickConfirmation, withSavedSearchFacts } from "./run-tool-gate.js";

/**
 * The cost card of a search is skipped only when a person clicked. These run the gate's own check with the real token
 * code over a small table, and then ask the approval rules what they make of the arguments that come out.
 */

function database(
  rounds: Array<{ id: string; name: string; spaceId: string; maxResults: number }> = [],
) {
  const confirmations: Array<Record<string, unknown>> = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === "object" && "gte" in value)
        return Number(row[key]) >= Number((value as { gte: number }).gte);
      if (value && typeof value === "object" && "gt" in value)
        return (row[key] as Date) > (value as { gt: Date }).gt;
      return row[key] === value;
    });
  return {
    confirmations,
    prisma: {
      spendConfirmation: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          confirmations.push({ usedAt: null, usedByExecutionId: null, ...data });
        },
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
          const row = confirmations.find((candidate) => matches(candidate, where));
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          confirmations.find((candidate) => matches(candidate, where)) ?? null,
      },
      discoveryRound: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          rounds.find((round) => matches(round as never, where)) ?? null,
      },
    } as never,
  };
}

const me = { spaceId: "ws", userId: "u1" };
const base = { ...me, executionId: "exec-1", tainted: false };
const issue = (db: ReturnType<typeof database>, credits: number, who = me) =>
  issueSpendConfirmation(db.prisma, { ...who, kind: "discovery", maxCredits: credits });

describe("a search skips its cost card only for a click a person made", () => {
  it("skips it with the token of a click that showed the cost", async () => {
    const db = database();
    const token = await issue(db, 10);
    const args = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, state: "SP", confirmationToken: token },
    });
    expect(args).toMatchObject({ exactCount: 10, state: "SP", alreadyConfirmed: true });
    // The token is spent and is not handed on to the tool.
    expect(args).not.toHaveProperty("confirmationToken");
    expect(toolConfirmsSpend("discovery_search", args)).toBe(false);
    expect(toolRequiresExplicitApproval("discovery_search", args)).toBe(false);
  });

  it("still shows the card when the model only sets the flag itself", async () => {
    const db = database();
    const args = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, alreadyConfirmed: true },
    });
    expect(args).not.toHaveProperty("alreadyConfirmed");
    expect(toolConfirmsSpend("discovery_search", args)).toBe(true);
  });

  it("still shows the card for a token the model made up, or reused", async () => {
    const db = database();
    const token = await issue(db, 10);
    const forged = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, confirmationToken: "abc123", alreadyConfirmed: true },
    });
    expect(toolConfirmsSpend("discovery_search", forged)).toBe(true);
    const first = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_search", first)).toBe(false);
    // The same click does not pay for a second search by another call.
    const second = await applyClickConfirmation({
      ...base,
      executionId: "exec-2",
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_search", second)).toBe(true);
  });

  it("covers what the button showed and no more: asking for more companies shows the card", async () => {
    const db = database();
    const token = await issue(db, 10);
    const bigger = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 20, confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_search", bigger)).toBe(true);
    // The click was not spent by the refusal: the search it was for still goes through.
    const same = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_search", same)).toBe(false);
  });

  it("is no use to another person or another space", async () => {
    const db = database();
    const token = await issue(db, 10);
    for (const who of [{ userId: "u2" }, { spaceId: "other" }]) {
      const args = await applyClickConfirmation({
        ...base,
        ...who,
        prisma: db.prisma,
        name: "discovery_search",
        args: { exactCount: 10, confirmationToken: token },
      });
      expect(toolConfirmsSpend("discovery_search", args)).toBe(true);
    }
  });

  it("is not honored on a run that outside content has touched, and is not spent there", async () => {
    const db = database();
    const token = await issue(db, 10);
    const args = await applyClickConfirmation({
      ...base,
      tainted: true,
      prisma: db.prisma,
      name: "discovery_search",
      args: { exactCount: 10, confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_search", args)).toBe(true);
    expect(db.confirmations[0]?.usedAt).toBeNull();
  });

  it("prices a saved search by its own cap, not by the numbers the model typed", async () => {
    const db = database([{ id: "r1", name: "Marketing SP", spaceId: "ws", maxResults: 10 }]);
    const token = await issue(db, 10);
    // The model claims a cheap search; the search's cap is 10, which is what the click showed.
    const byId = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_round_run",
      args: { roundId: "r1", credits: 1, maxCompanies: 1, confirmationToken: token },
    });
    expect(byId).toMatchObject({ alreadyConfirmed: true });
    expect(toolConfirmsSpend("discovery_round_run", byId)).toBe(false);
    const small = await issue(db, 3);
    const tooCheap = await applyClickConfirmation({
      ...base,
      executionId: "exec-2",
      prisma: db.prisma,
      name: "discovery_round_run",
      args: { name: "Marketing SP", credits: 1, confirmationToken: small },
    });
    // The search costs 10 and the click showed 3: the card is shown.
    expect(toolConfirmsSpend("discovery_round_run", tooCheap)).toBe(true);
  });

  it("confirms nothing for a saved search that cannot be found", async () => {
    const db = database();
    const token = await issue(db, 10);
    const args = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_round_run",
      args: { roundId: "missing", confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_round_run", args)).toBe(true);
    const none = await applyClickConfirmation({
      ...base,
      prisma: db.prisma,
      name: "discovery_round_run",
      args: { confirmationToken: token },
    });
    expect(toolConfirmsSpend("discovery_round_run", none)).toBe(true);
  });
});

describe("a saved search's card", () => {
  it("shows the search's own name, cap and price, not what the model typed", async () => {
    const db = database([{ id: "r1", name: "Advocacia SP", spaceId: "ws", maxResults: 20 }]);
    const args = await withSavedSearchFacts(db.prisma, "ws", { roundId: "r1", credits: 0 });
    expect(args).toMatchObject({
      roundId: "r1",
      name: "Advocacia SP",
      maxCompanies: 20,
      credits: 20,
    });
    const byName = await withSavedSearchFacts(db.prisma, "ws", { name: "Advocacia SP" });
    expect(byName).toMatchObject({ roundId: "r1", credits: 20 });
  });

  it("leaves a call to a search that is not there as it was", async () => {
    const db = database();
    expect(await withSavedSearchFacts(db.prisma, "ws", { roundId: "x" })).toEqual({ roundId: "x" });
  });
});
