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

describePostgres("announcement_dismissals row-level security isolation", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const tag = `${Date.now()}`;
  const orgId = `ann-org-${tag}`;
  const spaceA = `ann-space-a-${tag}`;
  const spaceB = `ann-space-b-${tag}`;
  const userA = `ann-user-a-${tag}`;
  const userB = `ann-user-b-${tag}`;
  const annId = `ann-${tag}`;

  beforeAll(async () => {
    db = createDb(runtimeUrl!);
    prisma = db.prisma;
    await runAsSystem("announcements rls fixture setup", async () => {
      await prisma.organization.create({
        data: { id: orgId, name: "Ann RLS Org", slug: orgId, createdAt: new Date() },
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
      await prisma.announcement.create({
        data: {
          id: annId,
          label: "New",
          title: "Release notes",
          body: "Updated data analysis tools.",
          published: true,
        },
      });
    });
  });

  afterAll(async () => {
    await runAsSystem("announcements rls fixture cleanup", async () => {
      await prisma.announcement.delete({ where: { id: annId } }).catch(() => undefined);
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: { in: [userA, userB] } } })
        .catch(() => undefined);
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("isolates announcement_dismissals between two spaces", async () => {
    expect((await describeRowSecurity(prisma)).enforced).toBe(true);

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      await prisma.announcementDismissal.create({
        data: { spaceId: spaceA, userId: userA, announcementId: annId },
      });
    });

    await runAsTenant({ spaceId: spaceB, userId: userB }, async () => {
      expect(await prisma.announcementDismissal.findMany()).toHaveLength(0);
    });

    await runAsTenant({ spaceId: spaceA, userId: userA }, async () => {
      expect(await prisma.announcementDismissal.findMany()).toHaveLength(1);
    });
  });
});
