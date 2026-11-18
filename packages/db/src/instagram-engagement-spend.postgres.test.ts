import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import {
  getMonthlyInstagramEngagementSpendUsd,
  INSTAGRAM_ENGAGEMENT_COST_SOURCE_PREFIX,
  recordInstagramEngagementSpendUsd,
} from "./instagram-engagement.js";
import { runAsSystem } from "./row-security.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl
    ? describe.sequential
    : describe.skip;

describePostgres("monthly Instagram engagement spend (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const orgId = `igs-org-${tag}`;
  const userId = `igs-user-${tag}`;
  const space = `igs-space-${tag}`;
  const otherSpace = `igs-space-other-${tag}`;
  const utcMonthStart = (now: Date) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const insertCost = (spaceId: string, suffix: string, usd: number, createdAt: Date) =>
    prisma.platformProviderCost.create({
      data: {
        organizationId: orgId,
        provider: "apify",
        costMicros: BigInt(Math.round(usd * 1_000_000)),
        source: `${INSTAGRAM_ENGAGEMENT_COST_SOURCE_PREFIX}${spaceId}:${suffix}`,
        createdAt,
      },
    });

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("instagram spend fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "IG Spend Org", slug: orgId, createdAt: new Date() },
      });
      await prisma.user.create({
        data: {
          id: userId,
          name: "IG Spend User",
          email: `${userId}@example.test`,
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
      await prisma.space.createMany({
        data: [
          { id: space, organizationId: orgId, name: "IG Spend A", createdByUserId: userId },
          { id: otherSpace, organizationId: orgId, name: "IG Spend B", createdByUserId: userId },
        ],
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("instagram spend fixture cleanup", async () => {
      await prisma.platformProviderCost.deleteMany({ where: { organizationId: orgId } });
      await prisma.space.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    });
    await prisma.$disconnect();
  });

  it("reads back US$2.50 recorded this month, scoped to the space", async () => {
    await runAsSystem("instagram spend read", async () => {
      await recordInstagramEngagementSpendUsd(prisma, space, 2.5, `now-${tag}`);
      await recordInstagramEngagementSpendUsd(prisma, otherSpace, 1, `now-${tag}`);
      const spent = await getMonthlyInstagramEngagementSpendUsd(
        prisma,
        space,
        utcMonthStart(new Date()),
      );
      expect(spent).toBeCloseTo(2.5, 6);
    });
  });

  it("counts the whole UTC month, including rows after 21:00 BRT on the 1st and the last instant of the month", async () => {
    await runAsSystem("instagram spend month edges", async () => {
      const month = new Date(Date.UTC(2031, 2, 1)); // March 2031
      // 21:30 BRT on the 31st of the previous month is 00:30 UTC on the 1st: a March row.
      await insertCost(space, `edge-first-${tag}`, 1, new Date("2031-03-01T00:30:00.000Z"));
      // Mid-month and the last instant of March (still 20:59 BRT).
      await insertCost(space, `edge-mid-${tag}`, 0.5, new Date("2031-03-15T12:00:00.000Z"));
      await insertCost(space, `edge-last-${tag}`, 0.25, new Date("2031-03-31T23:59:59.999Z"));
      // Outside: one ms before March, and the first instant of April.
      await insertCost(space, `edge-before-${tag}`, 10, new Date("2031-02-28T23:59:59.999Z"));
      await insertCost(space, `edge-after-${tag}`, 10, new Date("2031-04-01T00:00:00.000Z"));
      const spent = await getMonthlyInstagramEngagementSpendUsd(prisma, space, month);
      expect(spent).toBeCloseTo(1.75, 6);
    });
  });
});
