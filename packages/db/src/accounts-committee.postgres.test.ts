import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addContactToAccount,
  decideContact,
  listAccountRows,
  listContactRows,
  toAccountDto,
} from "./accounts.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("account committee (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `com-organization-${suffix}`;
  const spaceA = `com-space-a-${suffix}`;
  const userId = `com-user-${suffix}`;
  const tenantA = { spaceId: spaceA, userId };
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
      data: { id: userId, name: "Committee tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Com Org", slug: organizationId, createdAt: new Date() },
    });
    await fixtures.space.create({ data: { id: spaceA, organizationId, name: spaceA } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await fixtures.organization.deleteMany({ where: { id: organizationId } });
    await fixtures.user.delete({ where: { id: userId } });
    await close();
  });

  it("accepts a suggested contact and keeps one added by hand in the list", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Acme", domain: "acme-com.example" },
    });
    const result = await runAsTenant(tenantA, async () => {
      await addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "By hand",
      });
      const suggested = await addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Suggested",
        email: "s@acme-com.example",
        committeeRole: "decision_maker",
      });
      const before = await listContactRows(prisma, spaceA, account.id, 10);
      const decided = await decideContact(prisma, spaceA, {
        id: suggested.id,
        status: "accepted",
      });
      return { suggested, before, decided };
    });
    expect(result.suggested.committeeStatus).toBe("suggested");
    expect(result.suggested.committeeRole).toBe("decision_maker");
    expect(result.before.map((contact) => contact.name).sort()).toEqual(["By hand", "Suggested"]);
    expect(result.decided).toMatchObject({ ok: true, value: { committeeStatus: "accepted" } });
  });

  it("keeps a discarded contact out of the committee but in the database", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Beta", domain: "beta-com.example" },
    });
    const result = await runAsTenant(tenantA, async () => {
      const suggested = await addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Nope",
        email: "nope@beta-com.example",
        committeeRole: "champion",
      });
      await decideContact(prisma, spaceA, { id: suggested.id, status: "discarded" });
      const listed = await listContactRows(prisma, spaceA, account.id, 10);
      const [accountRow] = await listAccountRows(prisma, spaceA, { q: "beta-com" }, 10);
      return { listed, dto: toAccountDto(accountRow!, new Date()) };
    });
    expect(result.listed).toEqual([]);
    expect(result.dto.contactCount).toBe(0);
    expect(await fixtures.targetContact.count({ where: { accountId: account.id } })).toBe(1);
  });

  it("does not suggest a discarded e-mail again", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Gamma", domain: "gamma-com.example" },
    });
    const again = await runAsTenant(tenantA, async () => {
      const first = await addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Once",
        email: "once@gamma-com.example",
        committeeRole: "influencer",
      });
      await decideContact(prisma, spaceA, { id: first.id, status: "discarded" });
      return addContactToAccount(prisma, {
        spaceId: spaceA,
        accountId: account.id,
        name: "Once",
        email: "once@gamma-com.example",
        committeeRole: "influencer",
      });
    });
    expect(again.committeeStatus).toBe("discarded");
    expect(await fixtures.targetContact.count({ where: { accountId: account.id } })).toBe(1);
  });
});
