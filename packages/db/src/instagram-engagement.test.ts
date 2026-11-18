import { describe, expect, it, vi } from "vitest";
import {
  forgetInstagramHandle,
  getInstagramEngagementSummary,
  getMonthlyInstagramEngagementSpendUsd,
  listInstagramUnmatchedHandles,
  normalizeInstagramHandle,
  pruneExpiredInstagramData,
  recordInstagramEngagementSpendUsd,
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

  it("reads and records monthly Instagram engagement Apify spend per space", async () => {
    const upserts: Array<Record<string, unknown>> = [];
    const prisma = {
      space: {
        findUnique: vi.fn(async () => ({ organizationId: "org-1" })),
      },
      platformProviderCost: {
        aggregate: vi.fn(async () => ({ _sum: { costMicros: 3_000_000n } })),
        upsert: vi.fn(async (args: Record<string, unknown>) => {
          upserts.push(args);
          return args;
        }),
      },
    } as never;

    const spent = await getMonthlyInstagramEngagementSpendUsd(
      prisma,
      "space-1",
      new Date("2026-11-01T00:00:00.000Z"),
    );
    expect(spent).toBe(3);

    await recordInstagramEngagementSpendUsd(prisma, "space-1", 0.25, "run-1");
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({
      where: { source: "ig-engagement:space-1:run-1" },
      create: expect.objectContaining({
        organizationId: "org-1",
        provider: "apify",
        costMicros: 250_000n,
      }),
    });
  });
});
