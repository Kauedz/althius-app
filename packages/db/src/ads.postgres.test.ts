import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { describeRowSecurity } from "./database-access.js";
import { runAsSystem, runAsTenant } from "./row-security.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl
    ? describe.sequential
    : describe.skip;

describePostgres("marketing_ads row-level security isolation", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const spaceA = `ads-space-a-${tag}`;
  const spaceB = `ads-space-b-${tag}`;
  const userA = `ads-user-a-${tag}`;
  const userB = `ads-user-b-${tag}`;
  const orgId = `ads-org-${tag}`;

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("marketing_ads rls fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "Ads RLS Org", slug: orgId, createdAt: new Date() },
      });
      await prisma.user.createMany({
        data: [
          {
            id: userA,
            name: "Ads User A",
            email: `${userA}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: userB,
            name: "Ads User B",
            email: `${userB}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      });
      await prisma.space.createMany({
        data: [
          { id: spaceA, organizationId: orgId, name: "Ads Space A", createdByUserId: userA },
          { id: spaceB, organizationId: orgId, name: "Ads Space B", createdByUserId: userB },
        ],
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("marketing_ads rls fixture cleanup", async () => {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: { in: [userA, userB] } } })
        .catch(() => undefined);
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("isolates ad_accounts, ad_campaigns, ad_metrics_daily, and ad_sync_runs across two spaces", async () => {
    expect((await describeRowSecurity(prisma)).enforced).toBe(true);

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      const account = await prisma.adAccount.create({
        data: {
          spaceId: spaceA,
          platform: "meta_ads",
          externalAccountId: "act_space_a",
          name: "Conta Space A",
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          spaceId: spaceA,
          adAccountId: account.id,
          externalCampaignId: "cmp_a",
          name: "Campanha Secreta A",
        },
      });
      await prisma.adMetricDaily.create({
        data: {
          spaceId: spaceA,
          adAccountId: account.id,
          campaignId: campaign.id,
          date: "2027-01-10",
          currency: "BRL",
          spendMicros: 100_000_000n,
        },
      });
      await prisma.adSyncRun.create({
        data: {
          spaceId: spaceA,
          adAccountId: account.id,
          platform: "meta_ads",
          status: "ok",
          trigger: "manual",
          fromDate: "2027-01-01",
          toDate: "2027-01-10",
        },
      });
    });

    await runAsTenant({ spaceId: spaceB, userId: userB }, async () => {
      expect(await prisma.adAccount.findMany()).toHaveLength(0);
      expect(await prisma.adCampaign.findMany()).toHaveLength(0);
      expect(await prisma.adMetricDaily.findMany()).toHaveLength(0);
      expect(await prisma.adSyncRun.findMany()).toHaveLength(0);
    });
  });
});
