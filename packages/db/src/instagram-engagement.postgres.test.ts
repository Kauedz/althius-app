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

describePostgres("instagram_engagement row-level security isolation", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const spaceA = `ig-space-a-${tag}`;
  const spaceB = `ig-space-b-${tag}`;
  const userA = `ig-user-a-${tag}`;
  const userB = `ig-user-b-${tag}`;
  const orgId = `ig-org-${tag}`;

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("instagram_engagement rls fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "IG RLS Org", slug: orgId, createdAt: new Date() },
      });
      await prisma.user.createMany({
        data: [
          {
            id: userA,
            name: "IG User A",
            email: `${userA}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: userB,
            name: "IG User B",
            email: `${userB}@example.test`,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      });
      await prisma.space.createMany({
        data: [
          { id: spaceA, organizationId: orgId, name: "IG Space A", createdByUserId: userA },
          { id: spaceB, organizationId: orgId, name: "IG Space B", createdByUserId: userB },
        ],
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("instagram_engagement rls fixture cleanup", async () => {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: { in: [userA, userB] } } })
        .catch(() => undefined);
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("isolates instagram_engagements and instagram_profile_cache across two spaces", async () => {
    expect((await describeRowSecurity(prisma)).enforced).toBe(true);

    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 86_400_000);

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      await prisma.instagramEngagement.create({
        data: {
          spaceId: spaceA,
          postId: "ig_post_1",
          kind: "comment",
          handle: "empresa.a",
          confidence: "unmatched",
          occurredAt: now,
          expiresAt: expires,
        },
      });
      await prisma.instagramProfileCache.create({
        data: {
          spaceId: spaceA,
          handle: "empresa.a",
          isBusinessAccount: true,
          expiresAt: expires,
        },
      });
    });

    await runAsTenant({ spaceId: spaceB, userId: userB }, async () => {
      expect(await prisma.instagramEngagement.findMany()).toHaveLength(0);
      expect(await prisma.instagramProfileCache.findMany()).toHaveLength(0);
    });
  });
});
