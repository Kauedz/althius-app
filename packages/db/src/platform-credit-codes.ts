// W3b: códigos de crédito, a forma de liberar créditos pagos por boleto fora do app.
// Copiado do OpenBot: apps/auth-api/src/server/credit-codes.ts (generateCreditCode, creditCodeHash, refusal, limites
// por janela, redeemCreditCode) -> packages/db/src/platform-credit-codes.ts. Mesmas regras e mesma ordem de checagem;
// o SQL do D1 virou Prisma numa transação Postgres, o resgate é por organização (não por usuário ou servidor), e o
// crédito entra no diário do Althius como "grant" com a origem `code:<id>:<organização>`.
import {
  CREDIT_CODE_ALPHABET,
  CREDIT_CODE_LENGTH,
  CREDIT_CODE_LIMIT_WINDOW_MS,
  CREDIT_CODE_LIMITS,
  type CreditCodeCreated,
  type CreditCodeCreateInput,
  type CreditCodeLimit,
  type CreditCodeOutcome,
  isCreditCode,
  normalizeCreditCode,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { grantPlatformCredits } from "./platform-credits.js";

const DAY_MS = 24 * 60 * 60 * 1_000;

export type CreditCodeRefusal = Exclude<CreditCodeOutcome, "redeemed">;

export type CreditCodeRedeemOutcome =
  | { ok: true; credits: number; codeId: string }
  | { ok: false; outcome: CreditCodeRefusal; limit?: CreditCodeLimit };

/** Copiado do OpenBot: generateCreditCode. */
export function generateCreditCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CREDIT_CODE_LENGTH));
  return Array.from(bytes, (byte) => CREDIT_CODE_ALPHABET[byte % CREDIT_CODE_ALPHABET.length]).join(
    "",
  );
}

async function hexSha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Copiado do OpenBot: creditCodeHash. Only this is kept, so a leaked table gives no codes away. */
export function creditCodeHash(code: string): Promise<string> {
  return hexSha256(normalizeCreditCode(code));
}

/**
 * Makes a code worth `credits` that up to `maxRedemptions` workspaces can redeem, once each. The code itself is
 * returned only here.
 */
export async function createCreditCode(
  db: Pick<PrismaClient, "platformCreditCode">,
  input: CreditCodeCreateInput & { createdByUserId: string },
  now: Date,
): Promise<CreditCodeCreated> {
  const code = generateCreditCode();
  const expiresAt =
    input.validDays === null ? null : new Date(now.getTime() + input.validDays * DAY_MS);
  await db.platformCreditCode.create({
    data: {
      codeHash: await creditCodeHash(code),
      credits: input.credits,
      maxRedemptions: input.maxRedemptions,
      expiresAt,
      note: input.note,
      createdByUserId: input.createdByUserId,
      createdAt: now,
    },
  });
  return {
    code,
    credits: input.credits,
    maxRedemptions: input.maxRedemptions,
    expiresAt: expiresAt?.toISOString() ?? null,
  };
}

interface CodeRow {
  id: string;
  credits: number;
  maxRedemptions: number;
  redemptions: number;
  expiresAt: Date | null;
  disabledAt: Date | null;
  redeemed: boolean;
}

/** Copiado do OpenBot: refusal. */
function refusal(row: CodeRow | null, now: Date): CreditCodeRefusal | null {
  if (!row) return "invalid";
  if (row.disabledAt !== null) return "disabled";
  if (row.redeemed) return "redeemed_before";
  if (row.expiresAt !== null && row.expiresAt <= now) return "expired";
  if (row.redemptions >= row.maxRedemptions) return "used_up";
  return null;
}

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

async function bump(tx: Tx, keyHash: string, windowStart: Date): Promise<number> {
  const row = await tx.platformCreditCodeLimit.upsert({
    where: { keyHash_windowStart: { keyHash, windowStart } },
    create: { keyHash, windowStart, count: 1 },
    update: { count: { increment: 1 } },
  });
  return row.count;
}

async function counted(tx: Tx, keyHash: string, windowStart: Date): Promise<number> {
  const row = await tx.platformCreditCodeLimit.findUnique({
    where: { keyHash_windowStart: { keyHash, windowStart } },
  });
  return row?.count ?? 0;
}

async function findCode(
  tx: Tx,
  where: { codeHash: string } | { id: string },
  organizationId: string,
): Promise<CodeRow | null> {
  const row = await tx.platformCreditCode.findUnique({
    where,
    include: { redeemed: { where: { organizationId }, select: { codeId: true } } },
  });
  if (!row) return null;
  return {
    id: row.id,
    credits: row.credits,
    maxRedemptions: row.maxRedemptions,
    redemptions: row.redemptions,
    expiresAt: row.expiresAt,
    disabledAt: row.disabledAt,
    redeemed: row.redeemed.length > 0,
  };
}

/**
 * Copiado do OpenBot: CreditCodes.redeem. Counts the try first, so guessing is slow: a person and a workspace each
 * get a number of tries an hour, and fewer wrong codes. A good code adds its credits to the workspace once.
 */
export async function redeemCreditCode(
  prisma: Pick<PrismaClient, "$transaction">,
  input: { code: string; organizationId: string; userId: string },
  now: Date,
): Promise<CreditCodeRedeemOutcome> {
  const windowStart = new Date(
    Math.floor(now.getTime() / CREDIT_CODE_LIMIT_WINDOW_MS) * CREDIT_CODE_LIMIT_WINDOW_MS,
  );
  const keys = {
    accountTries: await hexSha256(`credit-code:account-tries:${input.userId}`),
    organizationTries: await hexSha256(`credit-code:organization-tries:${input.organizationId}`),
    accountWrong: await hexSha256(`credit-code:account-wrong:${input.userId}`),
    organizationWrong: await hexSha256(`credit-code:organization-wrong:${input.organizationId}`),
  };
  const code = normalizeCreditCode(input.code);
  const codeHash = isCreditCode(code) ? await creditCodeHash(code) : null;

  // The tries are counted in their own transaction, so a refused code still counts.
  const limit = await prisma.$transaction(async (tx): Promise<CreditCodeLimit | null> => {
    const accountTries = await bump(tx, keys.accountTries, windowStart);
    const organizationTries = await bump(tx, keys.organizationTries, windowStart);
    const accountWrong = await counted(tx, keys.accountWrong, windowStart);
    const organizationWrong = await counted(tx, keys.organizationWrong, windowStart);
    if (accountTries > CREDIT_CODE_LIMITS.account_tries) return "account_tries";
    if (organizationTries > CREDIT_CODE_LIMITS.organization_tries) return "organization_tries";
    if (accountWrong >= CREDIT_CODE_LIMITS.account_wrong) return "account_wrong";
    if (organizationWrong >= CREDIT_CODE_LIMITS.organization_wrong) return "organization_wrong";
    return null;
  });
  if (limit) return { ok: false, outcome: "rate_limited", limit };

  return prisma.$transaction(async (tx): Promise<CreditCodeRedeemOutcome> => {
    const found = codeHash ? await findCode(tx, { codeHash }, input.organizationId) : null;
    if (found) {
      // Two redemptions at once wait here, so the count below cannot pass the code's limit.
      await tx.$queryRaw`SELECT id FROM platform_credit_codes WHERE id = ${found.id} FOR UPDATE`;
    }
    const row = found ? await findCode(tx, { id: found.id }, input.organizationId) : null;
    const refused = refusal(row, now);
    if (refused || !row) {
      const outcome = refused ?? "invalid";
      if (outcome === "invalid" || outcome === "disabled") {
        await bump(tx, keys.accountWrong, windowStart);
        await bump(tx, keys.organizationWrong, windowStart);
      }
      return { ok: false, outcome };
    }
    await tx.platformCreditCodeRedemption.create({
      data: {
        codeId: row.id,
        organizationId: input.organizationId,
        userId: input.userId,
        redeemedAt: now,
      },
    });
    await tx.platformCreditCode.update({
      where: { id: row.id },
      data: { redemptions: { increment: 1 } },
    });
    await grantPlatformCredits(
      tx,
      {
        organizationId: input.organizationId,
        credits: row.credits,
        source: `code:${row.id}:${input.organizationId}`,
        userId: input.userId,
      },
      now,
    );
    return { ok: true, credits: row.credits, codeId: row.id };
  });
}
