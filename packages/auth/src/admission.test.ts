import { describe, expect, it, vi } from "vitest";
import { checkAdmission, hasPendingInvitation } from "./admission.js";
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
