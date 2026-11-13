import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";
import {
  listSenderAccounts,
  matrixLoginFor,
  removeSenderAccount,
  saveMatrixAccount,
} from "./sender-accounts.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("sender accounts (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `snd-organization-${suffix}`;
  const spaceA = `snd-space-a-${suffix}`;
  const spaceB = `snd-space-b-${suffix}`;
  const userId = `snd-user-${suffix}`;
  const otherUserId = `snd-other-${suffix}`;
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
    for (const id of [userId, otherUserId]) {
      await fixtures.user.create({
        data: { id, name: "Sender tester", email: `${id}@example.test` },
      });
    }
    await fixtures.organization.create({
      data: { id: organizationId, name: "Snd Org", slug: organizationId, createdAt: new Date() },
    });
    for (const id of [spaceA, spaceB]) {
      await fixtures.space.create({ data: { id, organizationId, name: id } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await fixtures.organization.deleteMany({ where: { id: organizationId } });
    await fixtures.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await close();
  });

  it("hides one space's sender accounts from another", async () => {
    await runAsTenant(tenantA, () =>
      saveMatrixAccount(prisma, spaceA, userId, "whatsapp", `login-${suffix}-w`),
    );
    expect(await runAsTenant(tenantB, () => prisma.senderAccount.count())).toBe(0);
    expect(await runAsTenant(tenantB, () => listSenderAccounts(prisma, spaceB, userId))).toEqual(
      [],
    );
  });

  it("hands out the bridge login, and replaces it on a new connection", async () => {
    const result = await runAsTenant(tenantA, async () => {
      const before = await matrixLoginFor(prisma, spaceA, userId, "linkedin");
      await saveMatrixAccount(prisma, spaceA, userId, "linkedin", `login-${suffix}-1`);
      const connected = await matrixLoginFor(prisma, spaceA, userId, "linkedin");
      await saveMatrixAccount(prisma, spaceA, userId, "linkedin", `login-${suffix}-2`);
      return {
        before,
        connected,
        after: await matrixLoginFor(prisma, spaceA, userId, "linkedin"),
        rows: await prisma.senderAccount.count({ where: { channel: "linkedin", userId } }),
      };
    });
    expect(result).toEqual({
      before: null,
      connected: `login-${suffix}-1`,
      after: `login-${suffix}-2`,
      rows: 1,
    });
  });

  it("never hands one person's account to another", async () => {
    const other = await runAsTenant({ spaceId: spaceA, userId: otherUserId }, () =>
      matrixLoginFor(prisma, spaceA, otherUserId, "linkedin"),
    );
    expect(other).toBeNull();
  });

  it("removes the account and pauses only the sequences that needed it", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Pausable", domain: `pausable-${suffix}.example` },
    });
    const sequence = (name: string, channel: string) =>
      fixtures.targetSequence.create({
        data: {
          spaceId: spaceA,
          accountId: account.id,
          name,
          status: "active",
          approvedByUserId: userId,
          steps: { create: [{ spaceId: spaceA, order: 1, channel, title: "t", body: "b" }] },
        },
      });
    const needs = await sequence("needs linkedin", "linkedin");
    const other = await sequence("needs email", "email");
    await runAsTenant(tenantA, () => removeSenderAccount(prisma, spaceA, userId, "linkedin"));
    expect(
      await runAsTenant(tenantA, () => matrixLoginFor(prisma, spaceA, userId, "linkedin")),
    ).toBeNull();
    const paused = await fixtures.targetSequence.findUniqueOrThrow({ where: { id: needs.id } });
    expect(paused).toMatchObject({ status: "paused", pauseReason: "sender_lost" });
    const kept = await fixtures.targetSequence.findUniqueOrThrow({ where: { id: other.id } });
    expect(kept.status).toBe("active");
  });
});
