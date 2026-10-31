import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addContactToAccount,
  createAccountWithDomain,
  listAccountRows,
  toAccountDto,
  toContactDto,
} from "./accounts.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, drainUnscopedDatabaseAccess, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("accounts (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `acc-organization-${suffix}`;
  const spaceA = `acc-space-a-${suffix}`;
  const spaceB = `acc-space-b-${suffix}`;
  const userId = `acc-user-${suffix}`;
  const tenantA = { spaceId: spaceA, userId };
  const tenantB = { spaceId: spaceB, userId };
  const now = new Date("2026-10-31T12:00:00.000Z");
  const DAY = 24 * 60 * 60 * 1000;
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
      data: { id: userId, name: "Accounts tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Acc Org", slug: organizationId, createdAt: new Date() },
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

  it("hides a space's accounts, contacts and signals from another space", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Hidden", domain: "hidden.example" },
    });
    await fixtures.targetContact.create({
      data: { spaceId: spaceA, accountId: account.id, name: "Maria" },
    });
    await fixtures.targetAccountSignal.create({
      data: { spaceId: spaceA, accountId: account.id, phrase: "Hiring" },
    });
    const asB = await runAsTenant(tenantB, async () => ({
      accounts: await prisma.targetAccount.count(),
      contacts: await prisma.targetContact.count(),
      signals: await prisma.targetAccountSignal.count(),
    }));
    expect(asB).toEqual({ accounts: 0, contacts: 0, signals: 0 });
    const asA = await runAsTenant(tenantA, () => prisma.targetAccount.count());
    expect(asA).toBeGreaterThan(0);
  });

  it("refuses to write without a tenant context", async () => {
    await expect(
      prisma.targetAccount.create({ data: { spaceId: spaceA, name: "No context" } }),
    ).rejects.toThrow();
    // The unscoped write above is deliberate.
    expect(drainUnscopedDatabaseAccess().join("")).toContain("TargetAccount.create");
  });

  it("keeps one account per domain in a space and allows the same domain in another", async () => {
    await runAsTenant(tenantA, () =>
      createAccountWithDomain(prisma, { spaceId: spaceA, name: "Acme", domain: "acme.example" }),
    );
    const again = await runAsTenant(tenantA, () =>
      createAccountWithDomain(prisma, { spaceId: spaceA, name: "Other", domain: "acme.example" }),
    );
    expect(again.name).toBe("Acme");
    const inB = await runAsTenant(tenantB, () =>
      createAccountWithDomain(prisma, { spaceId: spaceB, name: "Acme B", domain: "acme.example" }),
    );
    expect(inB.name).toBe("Acme B");
    expect(
      await fixtures.targetAccount.count({ where: { spaceId: spaceA, domain: "acme.example" } }),
    ).toBe(1);
  });

  it("returns the existing account on a concurrent create of the same domain", async () => {
    const rows = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        runAsTenant(tenantA, () =>
          createAccountWithDomain(prisma, {
            spaceId: spaceA,
            name: `Race ${index}`,
            domain: "race.example",
          }),
        ),
      ),
    );
    expect(new Set(rows.map((row) => row.id)).size).toBe(1);
    expect(
      await fixtures.targetAccount.count({ where: { spaceId: spaceA, domain: "race.example" } }),
    ).toBe(1);
  });

  it("returns the existing contact for a repeated e-mail on the same account", async () => {
    const account = await runAsTenant(tenantA, () =>
      createAccountWithDomain(prisma, { spaceId: spaceA, name: "Mail", domain: "mail.example" }),
    );
    const first = await runAsTenant(tenantA, () =>
      addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Rita",
        email: "Rita@Mail.example",
      }),
    );
    const again = await runAsTenant(tenantA, () =>
      addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Other",
        email: "rita@mail.example",
      }),
    );
    expect(again.id).toBe(first.id);
    expect(await fixtures.targetContact.count({ where: { accountId: account.id } })).toBe(1);
  });

  it("lets accounts without a domain coexist", async () => {
    await runAsTenant(tenantA, async () => {
      await createAccountWithDomain(prisma, { spaceId: spaceA, name: "Loose 1" });
      await createAccountWithDomain(prisma, { spaceId: spaceA, name: "Loose 2" });
    });
    expect(
      await fixtures.targetAccount.count({ where: { spaceId: spaceA, domain: null } }),
    ).toBeGreaterThanOrEqual(2);
  });

  it("cascades contacts and signals when the account goes", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Gone", domain: "gone.example" },
    });
    await fixtures.targetContact.create({
      data: { spaceId: spaceA, accountId: account.id, name: "Ana" },
    });
    await fixtures.targetAccountSignal.create({
      data: { spaceId: spaceA, accountId: account.id, phrase: "News" },
    });
    await fixtures.targetAccount.delete({ where: { id: account.id } });
    expect(await fixtures.targetContact.count({ where: { accountId: account.id } })).toBe(0);
    expect(await fixtures.targetAccountSignal.count({ where: { accountId: account.id } })).toBe(0);
  });

  it("derives hot signals, the last signal and the committee from the rows", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Derived", domain: "derived.example" },
    });
    await fixtures.targetAccountSignal.createMany({
      data: [
        {
          spaceId: spaceA,
          accountId: account.id,
          phrase: "Fresh",
          firedAt: new Date(now.getTime() - 2 * DAY),
        },
        {
          spaceId: spaceA,
          accountId: account.id,
          phrase: "Old",
          firedAt: new Date(now.getTime() - 40 * DAY),
        },
      ],
    });
    for (const name of ["A", "B", "C", "D"]) {
      await fixtures.targetContact.create({
        data: { spaceId: spaceA, accountId: account.id, name },
      });
    }
    const [row] = await runAsTenant(tenantA, () =>
      listAccountRows(prisma, spaceA, { q: "derived" }, 10),
    );
    const dto = toAccountDto(row!, now);
    expect(dto.hotSignals).toBe(1);
    expect(dto.lastSignal?.phrase).toBe("Fresh");
    expect(dto.contactCount).toBe(4);
    expect(dto.committee).toHaveLength(3);
    const contact = await fixtures.targetContact.findFirstOrThrow({
      where: { accountId: account.id },
      include: { account: { select: { name: true } } },
    });
    expect(toContactDto(contact).accountName).toBe("Derived");
  });
});
