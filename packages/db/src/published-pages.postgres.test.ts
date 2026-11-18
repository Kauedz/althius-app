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

describePostgres("published_pages row-level security isolation", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const orgId = `pub-org-${tag}`;
  const spaceA = `pub-space-a-${tag}`;
  const spaceB = `pub-space-b-${tag}`;
  const userA = `pub-user-a-${tag}`;
  const userB = `pub-user-b-${tag}`;
  const botA = `pub-bot-a-${tag}`;

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("published_pages rls fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "Pub RLS Org", slug: orgId, createdAt: new Date() },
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
      await prisma.bot.create({
        data: {
          id: botA,
          spaceId: spaceA,
          userId: userA,
          name: "Publisher",
          color: "oklch(0.55 0.14 250)",
        },
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("published_pages rls fixture cleanup", async () => {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: { in: [userA, userB] } } })
        .catch(() => undefined);
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("isolates published_pages between spaces while allowing system slug lookup", async () => {
    expect((await describeRowSecurity(prisma)).enforced).toBe(true);
    const slug = `pubslug-${tag}-012345`;

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      await prisma.publishedPage.create({
        data: {
          spaceId: spaceA,
          botId: botA,
          storageKey: "art-1",
          slug,
          title: "Space A Dashboard",
          contentHash: "hash-a",
          fileCount: 1,
          totalBytes: 120,
          createdById: userA,
        },
      });
    });

    await runAsTenant({ spaceId: spaceB, userId: userB }, async () => {
      expect(await prisma.publishedPage.findMany()).toHaveLength(0);
    });

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      expect(await prisma.publishedPage.findMany()).toHaveLength(1);
    });

    await runAsSystem("published-page-public-read", async () => {
      const found = await prisma.publishedPage.findFirst({ where: { slug, status: "live" } });
      expect(found?.title).toBe("Space A Dashboard");
    });
  });
});
