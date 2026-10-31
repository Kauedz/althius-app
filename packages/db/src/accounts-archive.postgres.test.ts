import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAccountWithDomain,
  getAccountRow,
  listAccountRows,
  listContactRows,
  setAccountArchived,
  toAccountDto,
} from "./accounts.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("archiving accounts (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `arc-organization-${suffix}`;
  const spaceA = `arc-space-a-${suffix}`;
  const spaceB = `arc-space-b-${suffix}`;
  const userId = `arc-user-${suffix}`;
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
      data: { id: userId, name: "Archive tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Arc Org", slug: organizationId, createdAt: new Date() },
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

  const make = (name: string, stage: "fit" | "meeting" = "fit") =>
    runAsTenant(tenantA, () =>
      createAccountWithDomain(prisma, { spaceId: spaceA, name, domain: `${name}.example`, stage }),
    );

  it("hides archived accounts from the default list and shows only them when asked", async () => {
    const keep = await make("keep");
    const gone = await make("gone");
    await runAsTenant(tenantA, () => setAccountArchived(prisma, spaceA, gone.id, true));
    const visible = await runAsTenant(tenantA, () => listAccountRows(prisma, spaceA, {}, 50));
    expect(visible.map((row) => row.id)).toContain(keep.id);
    expect(visible.map((row) => row.id)).not.toContain(gone.id);
    const archived = await runAsTenant(tenantA, () =>
      listAccountRows(prisma, spaceA, { archived: true }, 50),
    );
    expect(archived.map((row) => row.id)).toEqual([gone.id]);
    const dto = toAccountDto(archived[0]!, new Date());
    expect(dto.archivedAt).not.toBeNull();
  });

  it("restores to the same stage", async () => {
    const account = await make("restore-me", "meeting");
    await runAsTenant(tenantA, () => setAccountArchived(prisma, spaceA, account.id, true));
    const result = await runAsTenant(tenantA, () =>
      setAccountArchived(prisma, spaceA, account.id, false),
    );
    expect(result.ok).toBe(true);
    const row = await runAsTenant(tenantA, () => getAccountRow(prisma, spaceA, account.id));
    expect(row?.archivedAt).toBeNull();
    expect(row?.stage).toBe("meeting");
  });

  it("does not archive an account of another space", async () => {
    const account = await make("other-space");
    const result = await runAsTenant(tenantB, () =>
      setAccountArchived(prisma, spaceB, account.id, true),
    );
    expect(result).toEqual({ ok: false, error: "Account not found." });
    const row = await fixtures.targetAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(row.archivedAt).toBeNull();
  });

  it("hides the contacts of archived accounts from the default contact list", async () => {
    const account = await make("with-contacts");
    await fixtures.targetContact.create({
      data: { spaceId: spaceA, accountId: account.id, name: "Rita" },
    });
    await runAsTenant(tenantA, () => setAccountArchived(prisma, spaceA, account.id, true));
    const all = await runAsTenant(tenantA, () => listContactRows(prisma, spaceA, undefined, 50));
    expect(all.map((row) => row.accountId)).not.toContain(account.id);
    const direct = await runAsTenant(tenantA, () =>
      listContactRows(prisma, spaceA, account.id, 50),
    );
    expect(direct).toHaveLength(1);
  });
});
