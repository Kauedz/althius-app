import {
  buildNoShowFollowUpInput,
  LIVE_SEQUENCE_STATUSES,
  NO_SHOW_SEQUENCE_PREFIX,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { createSequence } from "./sequences.js";

export type NoShowFollowUpDb = Pick<
  PrismaClient,
  "targetAccount" | "targetContact" | "targetSequence"
>;

export type EnsureNoShowFollowUpResult =
  | { ok: true; created: true; sequenceId: string }
  | { ok: true; created: false; sequenceId: string | null }
  | { ok: false; error: string };

/**
 * G35: Automatically creates a proposed NoShow follow-up sequence when an account is
 * moved to the `no_show` stage. Strictly scoped to `spaceId`, idempotent (never
 * duplicates an existing live/proposed NoShow follow-up), and always created as
 * `proposed` (never auto-sent).
 */
export async function ensureNoShowFollowUpSequence(
  prisma: NoShowFollowUpDb,
  spaceId: string,
  input: {
    accountId: string;
    userId?: string | null | undefined;
    botId?: string | null | undefined;
  },
): Promise<EnsureNoShowFollowUpResult> {
  if (
    typeof prisma.targetSequence?.findFirst !== "function" ||
    typeof prisma.targetSequence?.create !== "function"
  ) {
    return { ok: true, created: false, sequenceId: null };
  }

  const existing = await prisma.targetSequence.findFirst({
    where: {
      spaceId,
      accountId: input.accountId,
      status: { in: [...LIVE_SEQUENCE_STATUSES] },
      name: { startsWith: NO_SHOW_SEQUENCE_PREFIX },
    },
    select: { id: true },
  });
  if (existing) {
    return { ok: true, created: false, sequenceId: existing.id };
  }

  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId, archivedAt: null },
    select: {
      id: true,
      name: true,
      assignedUserId: true,
      createdByUserId: true,
    },
  });
  if (!account) {
    return { ok: false, error: "Account not found." };
  }

  const contact =
    typeof prisma.targetContact?.findFirst === "function"
      ? await prisma.targetContact.findFirst({
          where: {
            spaceId,
            accountId: input.accountId,
            NOT: { committeeStatus: "discarded" },
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            linkedinUrl: true,
          },
          orderBy: [{ createdAt: "asc" }],
        })
      : null;

  const sequenceInput = buildNoShowFollowUpInput({
    accountId: account.id,
    accountName: account.name,
    contact,
  });

  // Respect account owner attribution so createSequence ownership checks pass cleanly.
  const creatorUserId = account.assignedUserId ?? account.createdByUserId ?? input.userId ?? null;
  const created = await createSequence(
    prisma as PrismaClient,
    spaceId,
    sequenceInput,
    { createdByBotId: input.botId ?? null, createdByUserId: creatorUserId },
    { reach: "skip" },
  );

  if (!created.ok) {
    return { ok: false, error: created.error };
  }

  return { ok: true, created: true, sequenceId: created.value.id };
}
