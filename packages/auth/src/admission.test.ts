import { describe, expect, it, vi } from "vitest";
import {
  approvedOnly,
  checkAdmission,
  hasPendingInvitation,
  recordWaitlistAttempt,
} from "./admission.js";
import type { AuthEnv } from "./index.js";

const baseEnv: AuthEnv = {
  secret: "test-secret-at-least-32-characters-long",
  baseURL: "https://api.example.test",
  webOrigin: "https://app.example.test",
  signupsEnabled: "true",
  signupAllowlist: undefined,
};

describe("checkAdmission", () => {
  it("admits anyone when signups are open and no allowlist is configured", async () => {
    const prisma = { invitation: { findFirst: vi.fn(async () => null) } };
    const result = await checkAdmission(prisma as never, baseEnv, "guest@example.test");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: false,
      reason: "open",
    });
  });

  it("requires email verification when open signup has a pending invitation", async () => {
    const prisma = {
      invitation: {
        findFirst: vi.fn(async () => ({ id: "inv-1" })),
      },
    };
    const result = await checkAdmission(prisma as never, baseEnv, "invited@example.test");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: true,
      reason: "invitation",
    });
  });

  it("blocks uninvited users when signups are closed", async () => {
    const env: AuthEnv = { ...baseEnv, signupsEnabled: "false" };
    const prisma = { invitation: { findFirst: vi.fn(async () => null) } };
    const result = await checkAdmission(prisma as never, env, "guest@example.test");
    expect(result).toEqual({
      admitted: false,
      requireEmailVerification: false,
      reason: "REGISTRATION_CLOSED",
    });
  });

  it("admits invited users when signups are closed", async () => {
    const env: AuthEnv = { ...baseEnv, signupsEnabled: "false" };
    const prisma = {
      invitation: {
        findFirst: vi.fn(async () => ({ id: "inv-1" })),
      },
    };
    const result = await checkAdmission(prisma as never, env, "INVITED@EXAMPLE.TEST");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: true,
      reason: "invitation",
    });
  });

  it("blocks users outside allowlist when no invitation exists", async () => {
    const env: AuthEnv = { ...baseEnv, signupAllowlist: "allowed@example.test" };
    const prisma = { invitation: { findFirst: vi.fn(async () => null) } };
    const result = await checkAdmission(prisma as never, env, "outsider@example.test");
    expect(result).toEqual({
      admitted: false,
      requireEmailVerification: false,
      reason: "EMAIL_NOT_ALLOWED",
    });
  });

  it("admits users in allowlist with required email verification", async () => {
    const env: AuthEnv = { ...baseEnv, signupAllowlist: "allowed@example.test" };
    const prisma = { invitation: { findFirst: vi.fn(async () => null) } };
    const result = await checkAdmission(prisma as never, env, "allowed@example.test");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: true,
      reason: "allowlist",
    });
  });

  it("admits users outside allowlist when a pending invitation exists", async () => {
    const env: AuthEnv = { ...baseEnv, signupAllowlist: "allowed@example.test" };
    const prisma = {
      invitation: {
        findFirst: vi.fn(async () => ({ id: "inv-1" })),
      },
    };
    const result = await checkAdmission(prisma as never, env, "invited-outsider@example.test");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: true,
      reason: "invitation",
    });
  });

  it("handles missing invitation table on minimal prisma mocks gracefully", async () => {
    const prisma = {};
    const result = await checkAdmission(prisma as never, baseEnv, "guest@example.test");
    expect(result).toEqual({
      admitted: true,
      requireEmailVerification: false,
      reason: "open",
    });
  });
});

describe("hasPendingInvitation", () => {
  it("normalizes email to lowercase and checks status and expiration", async () => {
    const findFirst = vi.fn(async () => ({ id: "inv-1" }));
    const prisma = { invitation: { findFirst } };
    const found = await hasPendingInvitation(prisma as never, "  USER@EXAMPLE.TEST  ");
    expect(found).toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        email: "user@example.test",
        status: "pending",
        expiresAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
  });

  it("returns false when no matching pending invitation is found", async () => {
    const prisma = { invitation: { findFirst: vi.fn(async () => null) } };
    const found = await hasPendingInvitation(prisma as never, "nobody@example.test");
    expect(found).toBe(false);
  });
});

describe("checkAdmission when only approved e-mails come in", () => {
  const env: AuthEnv = {
    ...baseEnv,
    signupApprovedOnly: "true",
    signupAllowlist: "ana@example.test,@acme.test",
    adminEmails: ["boss@example.test"],
  };
  /** A database where the e-mail has no invitation and belongs to no company. */
  const stranger = () => ({
    invitation: { findFirst: vi.fn(async () => null) },
    member: { findFirst: vi.fn(async () => null) },
  });
  const invited = stranger();

  it("admits an approved e-mail, by address or by domain, and always asks it to prove the mailbox", async () => {
    for (const email of ["Ana@Example.test", "anyone@acme.test"]) {
      expect(await checkAdmission(invited as never, env, email)).toEqual({
        admitted: true,
        requireEmailVerification: true,
        reason: "allowlist",
      });
    }
  });

  it("keeps out an e-mail that is not approved and belongs to no company of the operator", async () => {
    const result = await checkAdmission(invited as never, env, "friend@other.test");
    expect(result).toEqual({
      admitted: false,
      requireEmailVerification: false,
      reason: "EMAIL_NOT_ALLOWED",
    });
  });

  it("lets in a person invited to, or already in, a company the operator provisioned", async () => {
    const pending = { ...stranger(), invitation: { findFirst: vi.fn(async () => ({ id: "i" })) } };
    const member = { ...stranger(), member: { findFirst: vi.fn(async () => ({ id: "m" })) } };
    for (const prisma of [pending, member]) {
      expect(await checkAdmission(prisma as never, env, "Friend@Other.test")).toEqual({
        admitted: true,
        requireEmailVerification: true,
        reason: "allowlist",
      });
    }
    expect(pending.invitation.findFirst).toHaveBeenCalledWith({
      where: {
        email: "friend@other.test",
        status: "pending",
        expiresAt: { gt: expect.any(Date) },
        organization: { billing: { is: { customerId: { startsWith: "manual_" } } } },
      },
      select: { id: true },
    });
  });

  it("lets an operator in even when the list is empty, and lets nobody else in", async () => {
    const empty: AuthEnv = { ...env, signupAllowlist: undefined };
    expect((await checkAdmission(invited as never, empty, "boss@example.test")).admitted).toBe(
      true,
    );
    expect((await checkAdmission(invited as never, empty, "ana@example.test")).admitted).toBe(
      false,
    );
  });

  it("stays closed to everyone but an operator when sign-ups are switched off", async () => {
    const closed: AuthEnv = { ...env, signupsEnabled: "false" };
    expect(await checkAdmission(invited as never, closed, "ana@example.test")).toMatchObject({
      admitted: false,
      reason: "REGISTRATION_CLOSED",
    });
    expect(await checkAdmission(invited as never, closed, "Boss@Example.test")).toEqual({
      admitted: true,
      requireEmailVerification: true,
      reason: "allowlist",
    });
  });

  it("is off unless asked for", () => {
    expect(approvedOnly({ signupApprovedOnly: undefined })).toBe(false);
    expect(approvedOnly({ signupApprovedOnly: "false" })).toBe(false);
    expect(approvedOnly({ signupApprovedOnly: "true" })).toBe(true);
    expect(approvedOnly({ signupApprovedOnly: "1" })).toBe(true);
  });
});

describe("recordWaitlistAttempt", () => {
  function waitlist(options: { known?: boolean; count?: number; fail?: boolean } = {}) {
    const upsert = vi.fn(async () => {
      if (options.fail) throw new Error("database down");
      return {};
    });
    return {
      upsert,
      prisma: {
        waitlistEntry: {
          findUnique: vi.fn(async () => (options.known ? { id: "w1" } : null)),
          count: vi.fn(async () => options.count ?? 0),
          upsert,
        },
      } as never,
    };
  }

  it("writes the e-mail down in lower case, counting each new try", async () => {
    const { prisma, upsert } = waitlist();
    await recordWaitlistAttempt(prisma, "  Pedro@Example.TEST ");
    expect(upsert).toHaveBeenCalledWith({
      where: { email: "pedro@example.test" },
      create: { email: "pedro@example.test" },
      update: { attempts: { increment: 1 }, lastAttemptAt: expect.any(Date) },
    });
  });

  it("ignores what is not an e-mail, and a stranger when the line is full, but still counts one already on it", async () => {
    const bad = waitlist();
    await recordWaitlistAttempt(bad.prisma, "not-an-email");
    await recordWaitlistAttempt(bad.prisma, `${"a".repeat(260)}@example.test`);
    expect(bad.upsert).not.toHaveBeenCalled();
    const full = waitlist({ count: 10_000 });
    await recordWaitlistAttempt(full.prisma, "new@example.test");
    expect(full.upsert).not.toHaveBeenCalled();
    const known = waitlist({ count: 10_000, known: true });
    await recordWaitlistAttempt(known.prisma, "old@example.test");
    expect(known.upsert).toHaveBeenCalledTimes(1);
  });

  it("never lets a failure change the answer to the person", async () => {
    await expect(
      recordWaitlistAttempt(waitlist({ fail: true }).prisma, "pedro@example.test"),
    ).resolves.toBeUndefined();
  });
});
