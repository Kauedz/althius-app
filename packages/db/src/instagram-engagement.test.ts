import { describe, expect, it, vi } from "vitest";
import {
  forgetInstagramHandle,
  getInstagramEngagementSummary,
  listInstagramUnmatchedHandles,
  normalizeInstagramHandle,
  pruneExpiredInstagramData,
} from "./instagram-engagement.js";

describe("instagram-engagement db helpers", () => {
  it("normalizes Instagram handles cleanly", () => {
    expect(normalizeInstagramHandle("@Acme.Tech/")).toBe("acme.tech");
    expect(normalizeInstagramHandle("https://instagram.com/betalog?hl=pt")).toBe("betalog");
  });

  it("summarizes matched companies and aggregates unmatched handles with cached flags", async () => {
    const now = new Date("2026-11-18T12:00:00.000Z");
    const prisma = {
      instagramEngagement: {
        findMany: vi.fn(async ({ where }: { where: { matchedAccountId?: unknown } }) => {
          if (where.matchedAccountId && typeof where.matchedAccountId === "object") {
            return [
              {
                id: "eng-1",
                handle: "acme.br",
                kind: "comment",
                postId: "p1",
                postUrl: "https://instagram.com/p/1",
                commentText: "Gostei",
                confidence: "high",
                matchReason: "bio_domain",
                occurredAt: now,
                matchedAccount: { id: "acc-1", name: "Acme", domain: "acme.com.br" },
              },
            ];
          }
          return [
            { handle: "fulano", kind: "comment", occurredAt: now },
            { handle: "fulano", kind: "comment", occurredAt: new Date(now.getTime() - 1000) },
          ];
        }),
        count: vi.fn(async ({ where }: { where: { matchedAccountId: unknown } }) =>
          where.matchedAccountId === null ? 2 : 1,
        ),
      },
      instagramProfileCache: {
        findMany: vi.fn(async () => [
          {
            handle: "fulano",
            isBusinessAccount: true,
            businessCategory: "Software",
            externalUrl: "https://fulano.dev",
          },
        ]),
      },
    } as never;

    const summary = await getInstagramEngagementSummary(prisma, "space-1");
    expect(summary.matchedCompaniesCount).toBe(1);
    expect(summary.totalEngagements).toBe(1);
    expect(summary.unmatchedCount).toBe(2);
    expect(summary.matched[0]?.accountName).toBe("Acme");

    const unmatched = await listInstagramUnmatchedHandles(prisma, "space-1");
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]).toMatchObject({
      handle: "fulano",
      interactions: 2,
      isBusinessAccount: true,
      businessCategory: "Software",
    });
  });

  it("removes handle across engagements, profile cache, and contact handles on LGPD forget", async () => {
    const deletes: string[] = [];
    const tx = {
      instagramEngagement: {
        deleteMany: vi.fn(async ({ where }: { where: { handle: string } }) => {
          deletes.push(`eng:${where.handle}`);
          return { count: 2 };
        }),
      },
      instagramProfileCache: {
        deleteMany: vi.fn(async ({ where }: { where: { handle: string } }) => {
          deletes.push(`cache:${where.handle}`);
          return { count: 1 };
        }),
      },
      targetContactHandle: {
        deleteMany: vi.fn(async () => {
          deletes.push("handle");
          return { count: 1 };
        }),
      },
    };
    const prisma = {
      ...tx,
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<boolean>) => fn(tx)),
    } as never;

    const deleted = await forgetInstagramHandle(prisma, "space-1", "@Fulano");
    expect(deleted).toBe(true);
    expect(deletes).toEqual(["eng:fulano", "cache:fulano", "handle"]);
  });

  it("prunes expired retention and profile cache rows", async () => {
    const prisma = {
      instagramEngagement: { deleteMany: vi.fn(async () => ({ count: 3 })) },
      instagramProfileCache: { deleteMany: vi.fn(async () => ({ count: 4 })) },
    } as never;
    const pruned = await pruneExpiredInstagramData(prisma, new Date("2026-11-18T12:00:00.000Z"));
    expect(pruned).toEqual({ engagementsDeleted: 3, profilesDeleted: 4 });
  });
});
