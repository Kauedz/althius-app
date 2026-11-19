import { describe, expect, it, vi } from "vitest";
import { agentContextWithConfirmation } from "./thread-target.js";

const actor = { spaceId: "ws", userId: "u1" } as never;

function prisma() {
  const created: Array<{ data: Record<string, unknown> }> = [];
  return {
    created,
    prisma: {
      spendConfirmation: {
        create: vi.fn(async (args: { data: Record<string, unknown> }) => {
          created.push(args);
        }),
      },
    } as never,
  };
}

describe("a send that carries the click of a button that spends credits", () => {
  it("hands the model a one-time token and keeps only its hash", async () => {
    const db = prisma();
    const context = await agentContextWithConfirmation(db.prisma, actor, {
      agentContext: "DISCOVERY SEARCH REQUEST",
      spendConfirmation: { kind: "discovery", credits: 10 },
    });
    expect(context).toContain("DISCOVERY SEARCH REQUEST");
    expect(context).toContain("confirmationToken");
    expect(context).toContain("up to 10 credits");
    const token = /: ([A-Za-z0-9_-]{20,})\. It works once/.exec(context ?? "")?.[1];
    expect(token).toBeTruthy();
    // Issued for this person, in this space, for exactly what the button showed.
    expect(db.created[0]?.data).toMatchObject({
      spaceId: "ws",
      userId: "u1",
      kind: "discovery",
      maxCredits: 10,
    });
    expect(JSON.stringify(db.created)).not.toContain(token as string);
  });

  it("leaves a send with no click exactly as it was, and issues nothing", async () => {
    const db = prisma();
    expect(await agentContextWithConfirmation(db.prisma, actor, { agentContext: "x" })).toBe("x");
    expect(await agentContextWithConfirmation(db.prisma, actor, {})).toBeUndefined();
    expect(db.created).toEqual([]);
  });

  it("works with no other private instructions", async () => {
    const db = prisma();
    const context = await agentContextWithConfirmation(db.prisma, actor, {
      spendConfirmation: { kind: "discovery", credits: 5 },
    });
    expect(context?.startsWith("SPEND CONFIRMATION")).toBe(true);
  });

  it("turns the committee provider choices into private instructions for the model", async () => {
    const db = prisma();
    const context = await agentContextWithConfirmation(db.prisma, actor, {
      agentContext: "FIND COMMITTEE",
      enrichmentRequest: {
        version: 1,
        people: 3,
        providers: { profiles: "all", emails: "hunter", phones: "none" },
      },
    });
    expect(context).toContain("FIND COMMITTEE");
    expect(context).toContain("COMMITTEE ENRICHMENT REQUEST");
    expect(context).toContain('"emails": "hunter"');
    expect(context).toContain("emails: hunter");
    expect(db.created).toEqual([]);
  });
});
