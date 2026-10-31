import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccountRows, toAccountDto } from "./accounts.js";
import { createInteraction, listInteractionRows } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("account interactions (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `int-organization-${suffix}`;
  const spaceA = `int-space-a-${suffix}`;
  const spaceB = `int-space-b-${suffix}`;
  const userId = `int-user-${suffix}`;
  const tenantA = { spaceId: spaceA, userId };
  const tenantB = { spaceId: spaceB, userId };
  let prisma: PrismaClient;
  let fixtures: PrismaClient;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    fixtures = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
    await fixtures.user.create({
      data: { id: userId, name: "Interactions tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Int Org", slug: organizationId, createdAt: new Date() },
    });
    for (const id of [spaceA, spaceB]) {
      await fixtures.space.create({ data: { id, organizationId, name: id } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await fixtures.organization.deleteMany({ where: { id: organizationId } });
    await fixtures.user.delete({ where: { id: userId } });
    await close();
  });

  it("hides interactions from another space", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Hidden", domain: "hidden-int.example" },
    });
    await fixtures.targetInteraction.create({
      data: { spaceId: spaceA, accountId: account.id, kind: "call" },
    });
    const asB = await runAsTenant(tenantB, () => prisma.targetInteraction.count());
    expect(asB).toBe(0);
    const listedByB = await runAsTenant(tenantB, () =>
      listInteractionRows(prisma, spaceB, account.id),
    );
    expect(listedByB).toEqual([]);
  });

  it("derives the last contact from the newest interaction", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Derived", domain: "derived-int.example" },
    });
    const result = await runAsTenant(tenantA, async () => {
      await createInteraction(
        prisma,
        spaceA,
        { accountId: account.id, kind: "email_sent", occurredAt: "2026-10-01T00:00:00.000Z" },
        { createdByUserId: userId },
      );
      await createInteraction(
        prisma,
        spaceA,
        { accountId: account.id, kind: "call", occurredAt: "2026-10-20T00:00:00.000Z" },
        { createdByUserId: userId },
      );
      const [row] = await listAccountRows(prisma, spaceA, { q: "derived-int" }, 10);
      const listed = await listInteractionRows(prisma, spaceA, account.id);
      return { dto: toAccountDto(row!, new Date("2026-10-31T00:00:00.000Z")), listed };
    });
    expect(result.dto.lastContactAt).toBe("2026-10-20T00:00:00.000Z");
    expect(result.listed.map((row) => row.kind)).toEqual(["call", "email_sent"]);
  });
});
