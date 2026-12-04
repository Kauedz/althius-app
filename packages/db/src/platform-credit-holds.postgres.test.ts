import {
  CREDIT_HOLD_LIMIT_MS,
  CREDIT_HOLD_START_GRACE_MS,
  formatCreditCode,
} from "@althius/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { createCreditCode, redeemCreditCode } from "./platform-credit-codes.js";
import {
  findCreditHold,
  holdPlatformCredits,
  settleCreditHold,
  startCreditHold,
  sweepCreditHolds,
} from "./platform-credit-holds.js";
import {
  getPlatformCredits,
  setPlatformMonthlyAllowance,
  spendPlatformCredits,
} from "./platform-credits.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("credit holds and codes (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const userId = `hold-user-${suffix}`;
  const organizationId = `hold-org-${suffix}`;
  const otherOrganizationId = `hold-org-b-${suffix}`;
  const now = new Date();
  let prisma: PrismaClient;
  let close: () => Promise<void>;
  const job = (name: string) => `${name}-${suffix}`;
  const total = async (org = organizationId) => {
    const { balance } = await getPlatformCredits(prisma, org, now);
    return balance.total;
  };

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    close = async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    };
    await prisma.user.create({
      data: { id: userId, name: userId, email: `${userId}@althius.test`, emailVerified: false },
    });
    for (const id of [organizationId, otherOrganizationId]) {
      await prisma.organization.create({ data: { id, name: id, slug: id, createdAt: now } });
      await setPlatformMonthlyAllowance(
        prisma,
        { organizationId: id, monthlyAllowance: 10, userId },
        now,
      );
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.platformCreditCode.deleteMany({ where: { createdByUserId: userId } });
    await prisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId] } },
    });
    await prisma.platformCreditCodeLimit.deleteMany({});
    await prisma.user.deleteMany({ where: { id: userId } });
    await close();
  });

  it("sets credits aside, so a spend cannot use them, and refuses a hold the rest cannot cover", async () => {
    const held = await holdPlatformCredits(
      prisma,
      { jobId: job("a"), organizationId, action: "enrich.person", credits: 6 },
      now,
    );
    expect(held).toMatchObject({ ok: true, hold: { status: "held", credits: 6 } });
    await expect(
      holdPlatformCredits(
        prisma,
        { jobId: job("b"), organizationId, action: "enrich.person", credits: 5 },
        now,
      ),
    ).resolves.toMatchObject({ ok: false, reason: "not_enough", balance: { total: 4 } });
    await expect(
      spendPlatformCredits(prisma, { organizationId, credits: 5, action: "enrich.person" }, now),
    ).resolves.toMatchObject({ ok: false });
  });

  it("answers the same job with the same hold, and refuses a different request under it", async () => {
    await expect(
      holdPlatformCredits(
        prisma,
        { jobId: job("a"), organizationId, action: "enrich.person", credits: 6 },
        now,
      ),
    ).resolves.toMatchObject({ ok: true, hold: { jobId: job("a") } });
    await expect(
      holdPlatformCredits(
        prisma,
        { jobId: job("a"), organizationId, action: "enrich.person", credits: 2 },
        now,
      ),
    ).resolves.toEqual({ ok: false, reason: "job_conflict" });
  });

  it("charges finished work once, never above the hold", async () => {
    await startCreditHold(prisma, job("a"), now);
    const settled = await settleCreditHold(
      prisma,
      job("a"),
      { outcome: "completed", charged: 9 },
      now,
    );
    expect(settled).toMatchObject({ status: "charged", outcome: "completed", charged: 6 });
    await settleCreditHold(prisma, job("a"), { outcome: "completed" }, now);
    expect(await total()).toBe(4);
  });

  it("gives back the credits of work that failed", async () => {
    await holdPlatformCredits(
      prisma,
      { jobId: job("c"), organizationId, action: "enrich.person", credits: 3 },
      now,
    );
    const settled = await settleCreditHold(
      prisma,
      job("c"),
      { outcome: "failed", reason: "provider down" },
      now,
    );
    expect(settled).toMatchObject({
      status: "released",
      outcome: "failed",
      failureReason: "provider down",
    });
    expect(await total()).toBe(4);
  });

  it("gives back holds whose work never started, and holds past their limit", async () => {
    await holdPlatformCredits(
      prisma,
      { jobId: job("d"), organizationId, action: "x", credits: 1 },
      now,
    );
    await holdPlatformCredits(
      prisma,
      { jobId: job("e"), organizationId, action: "x", credits: 1 },
      now,
    );
    await startCreditHold(prisma, job("e"), now);
    const swept = await sweepCreditHolds(
      prisma,
      new Date(now.getTime() + CREDIT_HOLD_START_GRACE_MS + 1),
    );
    expect(swept.abandoned).toBeGreaterThanOrEqual(1);
    await expect(findCreditHold(prisma, job("d"))).resolves.toMatchObject({ outcome: "abandoned" });
    await expect(findCreditHold(prisma, job("e"))).resolves.toMatchObject({ status: "held" });
    await sweepCreditHolds(prisma, new Date(now.getTime() + CREDIT_HOLD_LIMIT_MS + 1));
    await expect(findCreditHold(prisma, job("e"))).resolves.toMatchObject({ outcome: "expired" });
  });

  it("adds a code's credits to a workspace once, keeps only its hash, and stops at its limit", async () => {
    const made = await createCreditCode(
      prisma,
      { credits: 50, maxRedemptions: 1, validDays: 30, note: "boleto 1", createdByUserId: userId },
      now,
    );
    const stored = await prisma.platformCreditCode.findFirst({
      where: { createdByUserId: userId },
    });
    expect(stored?.codeHash).not.toContain(made.code);
    const typed = formatCreditCode(made.code).toLowerCase();
    await expect(
      redeemCreditCode(prisma, { code: typed, organizationId, userId }, now),
    ).resolves.toMatchObject({
      ok: true,
      credits: 50,
    });
    expect(await total()).toBe(54);
    await expect(
      redeemCreditCode(prisma, { code: made.code, organizationId, userId }, now),
    ).resolves.toEqual({ ok: false, outcome: "redeemed_before" });
    await expect(
      redeemCreditCode(
        prisma,
        { code: made.code, organizationId: otherOrganizationId, userId },
        now,
      ),
    ).resolves.toEqual({ ok: false, outcome: "used_up" });
    expect(await total(otherOrganizationId)).toBe(10);
  });

  it("refuses an expired or unknown code, and slows down guessing", async () => {
    const made = await createCreditCode(
      prisma,
      { credits: 5, maxRedemptions: 1, validDays: 1, note: "", createdByUserId: userId },
      now,
    );
    const later = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1_000);
    await expect(
      redeemCreditCode(
        prisma,
        { code: made.code, organizationId: otherOrganizationId, userId },
        later,
      ),
    ).resolves.toEqual({ ok: false, outcome: "expired" });
    const outcomes: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      const result = await redeemCreditCode(
        prisma,
        { code: "AAAA-AAAA-AAAA-AAAA", organizationId: otherOrganizationId, userId },
        later,
      );
      if (!result.ok) outcomes.push(result.outcome);
    }
    expect(outcomes.slice(0, 10).every((outcome) => outcome === "invalid")).toBe(true);
    expect(outcomes[10]).toBe("rate_limited");
  });
});
