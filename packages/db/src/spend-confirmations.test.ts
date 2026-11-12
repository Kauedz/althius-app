import { describe, expect, it } from "vitest";
import {
  claimSpendConfirmation,
  issueSpendConfirmation,
  SPEND_CONFIRMATION_TTL_MS,
} from "./spend-confirmations.js";

/** A small table with the one atomic update the claim relies on: it changes a row only while it is still unused. */
function table() {
  const rows: Array<Record<string, unknown>> = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === "object" && "gte" in value)
        return Number(row[key]) >= Number((value as { gte: number }).gte);
      if (value && typeof value === "object" && "gt" in value)
        return (row[key] as Date) > (value as { gt: Date }).gt;
      return row[key] === value;
    });
  return {
    rows,
    db: {
      spendConfirmation: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          rows.push({
            id: `sc-${rows.length + 1}`,
            usedAt: null,
            usedByExecutionId: null,
            ...data,
          });
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          const row = rows.find((candidate) => matches(candidate, where));
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          rows.find((candidate) => matches(candidate, where)) ?? null,
      },
    } as never,
  };
}

const T0 = new Date("2026-11-11T12:00:00Z");
const me = { spaceId: "ws", userId: "u1", kind: "discovery" as const };
const claim = (
  db: never,
  token: string,
  over: Partial<Parameters<typeof claimSpendConfirmation>[1]> = {},
  at = T0,
) => claimSpendConfirmation(db, { token, ...me, credits: 10, executionId: "exec-1", ...over }, at);

describe("the proof that a person clicked a button that spends credits", () => {
  it("is a token that works once", async () => {
    const { db } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(await claim(db, token)).toBe(true);
    expect(await claim(db, token, { executionId: "exec-2" })).toBe(false);
  });

  it("keeps only a hash, so the table never holds a usable token", async () => {
    const { db, rows } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0]?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("covers what the button showed and no more", async () => {
    const { db } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(await claim(db, token, { credits: 11 })).toBe(false);
    // A refusal for too much does not spend it: the click still stands for what it showed.
    expect(await claim(db, token, { credits: 5 })).toBe(true);
  });

  it("expires", async () => {
    const { db } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    const late = new Date(T0.getTime() + SPEND_CONFIRMATION_TTL_MS + 1);
    expect(await claim(db, token, {}, late)).toBe(false);
    expect(
      await claim(db, token, {}, new Date(T0.getTime() + SPEND_CONFIRMATION_TTL_MS - 1000)),
    ).toBe(true);
  });

  it("is only good for the person, the space and the kind of spend it was issued for", async () => {
    const { db } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(await claim(db, token, { userId: "u2" })).toBe(false);
    expect(await claim(db, token, { spaceId: "other" })).toBe(false);
    expect(await claim(db, token, { kind: "other" as never })).toBe(false);
    expect(await claim(db, token)).toBe(true);
  });

  it("refuses a token nobody issued, however it is written", async () => {
    const { db } = table();
    await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(await claim(db, "guess")).toBe(false);
    expect(await claim(db, "")).toBe(false);
    expect(await claim(db, "x".repeat(500))).toBe(false);
    expect(await claim(db, "true")).toBe(false);
  });

  it("lets the same execution ask again after a crash, and no other", async () => {
    const { db } = table();
    const token = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(await claim(db, token, { executionId: "exec-1" })).toBe(true);
    expect(await claim(db, token, { executionId: "exec-1" })).toBe(true);
    expect(await claim(db, token, { executionId: "exec-2" })).toBe(false);
  });

  it("issues a different token each time", async () => {
    const { db } = table();
    const a = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    const b = await issueSpendConfirmation(db, { ...me, maxCredits: 10 }, T0);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(20);
  });
});
