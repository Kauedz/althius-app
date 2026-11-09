import { emailAllowed, signupPolicyFromEnv } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import type { AuthEnv } from "./index.js";

export type AdmissionResult =
  | {
      admitted: true;
      requireEmailVerification: boolean;
      reason: "open" | "allowlist" | "invitation";
    }
  | {
      admitted: false;
      requireEmailVerification: boolean;
      reason: "REGISTRATION_CLOSED" | "EMAIL_NOT_ALLOWED";
    };

export async function hasPendingInvitation(
  prisma: Pick<PrismaClient, "invitation">,
  email: string,
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!prisma.invitation) return false;
  const invite = await prisma.invitation.findFirst({
    where: {
      email: normalized,
      status: "pending",
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  return Boolean(invite);
}

export async function checkAdmission(
  prisma: Pick<PrismaClient, "invitation">,
  env: AuthEnv,
  email: string,
): Promise<AdmissionResult> {
  const normalized = email.trim().toLowerCase();
  const policy = signupPolicyFromEnv(env);

  if (policy.enabled && emailAllowed(normalized, policy.allowlist)) {
    const inviteExists = await hasPendingInvitation(prisma, normalized);
    return {
      admitted: true,
      requireEmailVerification: policy.allowlist.length > 0 || inviteExists,
      reason: inviteExists ? "invitation" : policy.allowlist.length > 0 ? "allowlist" : "open",
    };
  }

  const inviteExists = await hasPendingInvitation(prisma, normalized);
  if (inviteExists) {
    return {
      admitted: true,
      requireEmailVerification: true,
      reason: "invitation",
    };
  }

  return {
    admitted: false,
    requireEmailVerification: false,
    reason: policy.enabled ? "EMAIL_NOT_ALLOWED" : "REGISTRATION_CLOSED",
  };
}
