import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";
import {
  applySenderStatus,
  completeSenderAttempt,
  listSenderAccounts,
  removeSenderAccount,
  senderAccountFor,
  startSenderAttempt,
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
    await runAsTenant(tenantA, () => startSenderAttempt(prisma, spaceA, userId, "whatsapp"));
    expect(await runAsTenant(tenantB, () => prisma.senderAccount.count())).toBe(0);
    expect(await runAsTenant(tenantB, () => listSenderAccounts(prisma, spaceB, userId))).toEqual(
      [],
    );
  });

  it("connects through the attempt, hands the account out, and replaces it on a new connection", async () => {
    const result = await runAsTenant(tenantA, async () => {
      const first = await startSenderAttempt(prisma, spaceA, userId, "linkedin");
      const before = await senderAccountFor(prisma, spaceA, userId, "linkedin");
      const done = await completeSenderAttempt(prisma, {
        attemptId: first.attemptId,
        unipileAccountId: `uni-${suffix}-1`,
      });
      const connected = await senderAccountFor(prisma, spaceA, userId, "linkedin");
      const second = await startSenderAttempt(prisma, spaceA, userId, "linkedin");
      await completeSenderAttempt(prisma, {
        attemptId: second.attemptId,
        unipileAccountId: `uni-${suffix}-2`,
      });
      return {
        before,
        done,
        connected,
        after: await senderAccountFor(prisma, spaceA, userId, "linkedin"),
        rows: await prisma.senderAccount.count({ where: { channel: "linkedin", userId } }),
      };
    });
    expect(result).toEqual({
      before: null,
      done: "completed",
      connected: `uni-${suffix}-1`,
      after: `uni-${suffix}-2`,
      rows: 1,
    });
  });

  it("never hands one person's account to another", async () => {
    const other = await runAsTenant({ spaceId: spaceA, userId: otherUserId }, () =>
      senderAccountFor(prisma, spaceA, otherUserId, "linkedin"),
    );
    expect(other).toBeNull();
  });

  it("marks an account that dropped, pauses only what depended on it, and lets it come back", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Pausable", domain: `pausable-${suffix}.example` },
    });
    const sequence = (name: string, channel: string, approvedBy: string) =>
      fixtures.targetSequence.create({
        data: {
          spaceId: spaceA,
          accountId: account.id,
          name,
          status: "active",
          approvedByUserId: approvedBy,
          steps: { create: [{ spaceId: spaceA, order: 1, channel, title: "t", body: "b" }] },
        },
      });
    const needs = await sequence("needs email", "email", userId);
    const result = await runAsTenant(tenantA, async () => {
      const attempt = await startSenderAttempt(prisma, spaceA, userId, "email");
      await completeSenderAttempt(prisma, {
        attemptId: attempt.attemptId,
        unipileAccountId: `uni-${suffix}-mail`,
      });
      const lost = await applySenderStatus(prisma, `uni-${suffix}-mail`, "attention");
      const during = await senderAccountFor(prisma, spaceA, userId, "email");
      const back = await applySenderStatus(prisma, `uni-${suffix}-mail`, "connected");
      return { lost, during, back, after: await senderAccountFor(prisma, spaceA, userId, "email") };
    });
    expect(result).toEqual({
      lost: { changed: true, lost: true },
      during: null,
      back: { changed: true, lost: false },
      after: `uni-${suffix}-mail`,
    });
    const paused = await fixtures.targetSequence.findUniqueOrThrow({ where: { id: needs.id } });
    expect(paused).toMatchObject({ status: "paused", pauseReason: "sender_lost" });
  });

  it("removes the account and hands back what to delete at Unipile", async () => {
    const removed = await runAsTenant(tenantA, () =>
      removeSenderAccount(prisma, spaceA, userId, "linkedin"),
    );
    expect(removed).toEqual([`uni-${suffix}-2`]);
    expect(
      await runAsTenant(tenantA, () => senderAccountFor(prisma, spaceA, userId, "linkedin")),
    ).toBeNull();
  });
});
