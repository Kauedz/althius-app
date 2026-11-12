import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "./client.js";

/** How long a confirmation the person gave by clicking stays good. */
export const SPEND_CONFIRMATION_TTL_MS = 15 * 60 * 1000;

/** The kinds of spend a click can authorize. */
export type SpendConfirmationKind = "discovery";

type Db = Pick<PrismaClient, "spendConfirmation">;

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * A person clicked a button that spends credits ("Start search", Play on a saved search). This is the proof the click
 * happened: a random token the model is handed with the request, good once, until it expires, up to the credits the
 * button showed. Only a hash is kept, so reading the table never gives a usable token. The model cannot make one up,
 * and a flag it sets in a tool call means nothing.
 */
export async function issueSpendConfirmation(
  db: Db,
  input: {
    spaceId: string;
    userId: string;
    kind: SpendConfirmationKind;
    /** The most this click authorizes, as the button showed it. */
    maxCredits: number;
  },
  now = new Date(),
): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db.spendConfirmation.create({
    data: {
      spaceId: input.spaceId,
      userId: input.userId,
      kind: input.kind,
      maxCredits: Math.max(0, Math.floor(input.maxCredits)),
      tokenHash: hashOf(token),
      expiresAt: new Date(now.getTime() + SPEND_CONFIRMATION_TTL_MS),
    },
  });
  return token;
}

/**
 * Spends the confirmation, once. True when the token is one this person issued in this space, for this kind of spend,
 * unexpired, unused, and covers the credits the call would spend. The same execution asking again (a retry after a
 * crash) is let through, so a call is not asked twice for the same click; another call is not.
 */
export async function claimSpendConfirmation(
  db: Db,
  input: {
    token: string;
    spaceId: string;
    userId: string;
    kind: SpendConfirmationKind;
    credits: number;
    executionId: string;
  },
  now = new Date(),
): Promise<boolean> {
  if (!input.token || input.token.length > 200) return false;
  const tokenHash = hashOf(input.token);
  const mine = {
    tokenHash,
    spaceId: input.spaceId,
    userId: input.userId,
    kind: input.kind,
    maxCredits: { gte: Math.max(0, Math.ceil(input.credits)) },
  };
  const { count } = await db.spendConfirmation.updateMany({
    where: { ...mine, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now, usedByExecutionId: input.executionId },
  });
  if (count === 1) return true;
  const again = await db.spendConfirmation.findFirst({
    where: { ...mine, usedByExecutionId: input.executionId },
    select: { id: true },
  });
  return Boolean(again);
}
