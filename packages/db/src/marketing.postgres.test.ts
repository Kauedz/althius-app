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

describePostgres("marketing_core row-level security isolation", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const spaceA = `mkt-space-a-${tag}`;
  const spaceB = `mkt-space-b-${tag}`;
  const userA = `mkt-user-a-${tag}`;
  const userB = `mkt-user-b-${tag}`;
  const orgId = `mkt-org-${tag}`;

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("marketing_core rls fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "Mkt RLS Org", slug: orgId, createdAt: new Date() },
      });
      await prisma.user.createMany({
        data: [
          {
            id: userA,
            name: "User A",
            email: `${userA}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: userB,
            name: "User B",
            email: `${userB}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      });
      await prisma.space.createMany({
        data: [
          { id: spaceA, organizationId: orgId, name: "Space A", createdByUserId: userA },
          { id: spaceB, organizationId: orgId, name: "Space B", createdByUserId: userB },
        ],
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("marketing_core rls fixture cleanup", async () => {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: { in: [userA, userB] } } })
        .catch(() => undefined);
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("isolates marketing_channels, content_posts, and content_assets across two spaces", async () => {
    expect((await describeRowSecurity(prisma)).enforced).toBe(true);

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      const channel = await prisma.marketingChannel.create({
        data: {
          spaceId: spaceA,
          platform: "instagram",
          accountLabel: "@spacea",
          externalAccountId: "ig-a",
        },
      });
      await prisma.contentPost.create({
        data: {
          spaceId: spaceA,
          channelId: channel.id,
          platform: "instagram",
          caption: "Space A secret campaign",
          assets: {
            create: {
              spaceId: spaceA,
              mimeType: "image/jpeg",
              order: 0,
            },
          },
        },
      });
    });

    await runAsTenant({ spaceId: spaceB, userId: userB }, async () => {
      expect(await prisma.marketingChannel.findMany()).toHaveLength(0);
      expect(await prisma.contentPost.findMany()).toHaveLength(0);
      expect(await prisma.contentAsset.findMany()).toHaveLength(0);
    });

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      expect(await prisma.marketingChannel.findMany()).toHaveLength(1);
      expect(await prisma.contentPost.findMany()).toHaveLength(1);
      expect(await prisma.contentAsset.findMany()).toHaveLength(1);
    });
  });
});
