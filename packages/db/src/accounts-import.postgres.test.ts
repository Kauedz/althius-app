import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importAccounts } from "./accounts-import.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("importing accounts (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `imp-organization-${suffix}`;
  const spaceA = `imp-space-a-${suffix}`;
  const spaceB = `imp-space-b-${suffix}`;
  const userId = `imp-user-${suffix}`;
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
      data: { id: userId, name: "Import tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Imp Org", slug: organizationId, createdAt: new Date() },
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

  const creator = { createdByUserId: userId };
  const run = (tenant: typeof tenantA, rows: Parameters<typeof importAccounts>[2]) =>
    runAsTenant(tenant, () => importAccounts(prisma, tenant.spaceId, rows, creator));

  it("creates new accounts and counts existing domains", async () => {
    await run(tenantA, [{ name: "Existing", domain: "existing.example" }]);
    const result = await run(tenantA, [
      { name: "Existing again", domain: "https://www.Existing.example/pt" },
      { name: "New one", domain: "new-one.example", segment: "Logistics", fit: "fit" },
      { name: "No site" },
    ]);
    expect(result).toEqual({
      created: 2,
      existing: 1,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [],
    });
    const created = await fixtures.targetAccount.findFirstOrThrow({
      where: { spaceId: spaceA, domain: "new-one.example" },
    });
    expect(created).toMatchObject({ name: "New one", segment: "Logistics", fit: "fit" });
  });

  it("is safe to run twice", async () => {
    const rows = [{ name: "Twice", domain: "twice.example" }, { name: "Twice no site" }];
    expect(await run(tenantA, rows)).toMatchObject({ created: 2, existing: 0 });
    expect(await run(tenantA, rows)).toEqual({
      created: 0,
      existing: 2,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [],
    });
    expect(
      await fixtures.targetAccount.count({ where: { spaceId: spaceA, name: "Twice no site" } }),
    ).toBe(1);
  });

  it("rejects rows without a name or with a bad domain, with the reason", async () => {
    const result = await run(tenantA, [
      { name: "  " },
      { name: "Bad site", domain: "nodots" },
      { name: "Fine", domain: "fine.example" },
    ]);
    expect(result.created).toBe(1);
    expect(result.rejected).toEqual([
      { row: 1, reason: "Missing name" },
      { row: 2, reason: "Invalid website" },
    ]);
  });

  it("never touches another space", async () => {
    await run(tenantA, [{ name: "Shared", domain: "shared.example" }]);
    const result = await run(tenantB, [{ name: "Shared", domain: "shared.example" }]);
    expect(result).toEqual({
      created: 1,
      existing: 0,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [],
    });
    expect(
      await fixtures.targetAccount.count({
        where: { domain: "shared.example", spaceId: { in: [spaceA, spaceB] } },
      }),
    ).toBe(2);
  });
});
