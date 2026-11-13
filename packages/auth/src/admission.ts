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

/** The deployment lets in only the e-mails an operator approved: no open sign-up, and an invitation alone is not enough. */
export function approvedOnly(env: Pick<AuthEnv, "signupApprovedOnly">): boolean {
  return env.signupApprovedOnly === "true" || env.signupApprovedOnly === "1";
}

/** The most people the waiting list keeps, so strangers cannot fill the table. */
const WAITLIST_LIMIT = 10_000;

/** Writes down an e-mail that asked to come in and was not approved, so the operator can approve it later. */
export async function recordWaitlistAttempt(
  prisma: Pick<PrismaClient, "waitlistEntry">,
  email: string,
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !normalized.includes("@")) return;
  try {
    const known = await prisma.waitlistEntry.findUnique({
      where: { email: normalized },
      select: { id: true },
    });
    if (!known && (await prisma.waitlistEntry.count()) >= WAITLIST_LIMIT) return;
    await prisma.waitlistEntry.upsert({
      where: { email: normalized },
      create: { email: normalized },
      update: { attempts: { increment: 1 }, lastAttemptAt: new Date() },
    });
  } catch {
    // The list is a convenience for the operator: a failure here never changes the answer to the person.
  }
}

export async function checkAdmission(
  prisma: Pick<PrismaClient, "invitation">,
  env: AuthEnv,
  email: string,
): Promise<AdmissionResult> {
  const normalized = email.trim().toLowerCase();
  const policy = signupPolicyFromEnv(env);

  if (approvedOnly(env)) {
    // An operator always comes in: switching sign-ups off must never lock the operator out of their own deployment.
    const operator = (env.adminEmails ?? []).includes(normalized);
    if (!policy.enabled && !operator) {
      return { admitted: false, requireEmailVerification: false, reason: "REGISTRATION_CLOSED" };
    }
    const approved =
      operator || (policy.allowlist.length > 0 && emailAllowed(normalized, policy.allowlist));
    return approved
      ? { admitted: true, requireEmailVerification: true, reason: "allowlist" }
      : { admitted: false, requireEmailVerification: false, reason: "EMAIL_NOT_ALLOWED" };
  }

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
