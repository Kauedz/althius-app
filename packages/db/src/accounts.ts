import type { Account, AccountStage, Contact, Fit } from "@rakazo/contracts";
import { isSignalValid } from "@rakazo/contracts";
import type {
  TargetAccount as AccountRow,
  TargetContact as ContactRow,
  Prisma,
  PrismaClient,
  TargetAccountSignal as SignalRow,
} from "./client.js";

const COMMITTEE_PREVIEW = 3;

export type AccountRowWithRelations = AccountRow & {
  contacts: Pick<ContactRow, "name">[];
  signals: Pick<SignalRow, "phrase" | "source" | "firedAt">[];
};

const accountInclude = {
  contacts: { select: { name: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  signals: {
    select: { phrase: true, source: true, firedAt: true },
    orderBy: [{ firedAt: "desc" }, { id: "desc" }],
  },
} satisfies Prisma.TargetAccountInclude;

/** Unknown or legacy stage strings fall back to `discovery`, so an old row still renders. */
function coerceStage(value: string): AccountStage {
  const stages: readonly string[] = [
    "discovery",
    "hot",
    "fit",
    "reaching_out",
    "replied",
    "meeting",
    "in_crm",
    "discarded",
  ];
  return stages.includes(value) ? (value as AccountStage) : "discovery";
}

function coerceFit(value: string | null): Fit | null {
  return value === "fit" || value === "not_fit" ? value : null;
}

export function toAccountDto(row: AccountRowWithRelations, now: Date): Account {
  const last = row.signals[0];
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    domain: row.domain,
    segment: row.segment,
    fit: coerceFit(row.fit),
    stage: coerceStage(row.stage),
    hotSignals: row.signals.filter((signal) => isSignalValid(signal.firedAt.toISOString(), now))
      .length,
    lastSignal: last
      ? { phrase: last.phrase, firedAt: last.firedAt.toISOString(), source: last.source }
      : null,
    contactCount: row.contacts.length,
    committee: row.contacts.slice(0, COMMITTEE_PREVIEW).map((contact) => contact.name),
    createdByBotId: row.createdByBotId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toContactDto(row: ContactRow & { account: { name: string } }): Contact {
  return {
    id: row.id,
    accountId: row.accountId,
    accountName: row.account.name,
    name: row.name,
    role: row.role,
    email: row.email,
    phone: row.phone,
    linkedinUrl: row.linkedinUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Newest first, with the contacts and signals the DTO derives from. `q` matches name and domain. */
export async function listAccountRows(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  filter: { q?: string | undefined; stage?: AccountStage | undefined },
  take: number,
  cursor?: { createdAt: Date; id: string },
): Promise<AccountRowWithRelations[]> {
  const q = filter.q?.trim();
  return prisma.targetAccount.findMany({
    where: {
      spaceId,
      ...(filter.stage ? { stage: filter.stage } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { domain: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(cursor
        ? {
            AND: [
              {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              },
            ],
          }
        : {}),
    },
    include: accountInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

export async function getAccountRow(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
): Promise<AccountRowWithRelations | null> {
  return prisma.targetAccount.findFirst({
    where: { id, spaceId },
    include: accountInclude,
  });
}

export async function listContactRows(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  accountId: string | undefined,
  take: number,
  cursor?: { createdAt: Date; id: string },
) {
  return prisma.targetContact.findMany({
    where: {
      spaceId,
      ...(accountId ? { accountId } : {}),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    include: { account: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

/**
 * Creates the account, or returns the one the space already has for that domain. Two writers racing on
 * the same domain end with one row: the loser of the unique constraint reads the winner's.
 */
export async function createAccountWithDomain(
  prisma: Pick<PrismaClient, "targetAccount">,
  data: {
    spaceId: string;
    name: string;
    domain?: string | null | undefined;
    segment?: string | null | undefined;
    fit?: Fit | null | undefined;
    stage?: AccountStage | undefined;
  } & Creator,
): Promise<AccountRow> {
  const domain = data.domain ?? null;
  if (domain) {
    const existing = await prisma.targetAccount.findFirst({
      where: { spaceId: data.spaceId, domain },
    });
    if (existing) return existing;
  }
  try {
    return await prisma.targetAccount.create({
      data: {
        spaceId: data.spaceId,
        name: data.name,
        domain,
        segment: data.segment ?? null,
        fit: data.fit ?? null,
        stage: data.stage ?? "discovery",
        createdByBotId: data.createdByBotId ?? null,
        createdByUserId: data.createdByUserId ?? null,
      },
    });
  } catch (error) {
    if (!domain || !isUniqueViolation(error)) throw error;
    return prisma.targetAccount.findFirstOrThrow({ where: { spaceId: data.spaceId, domain } });
  }
}

/** Adds the contact, or returns the one the account already has for that e-mail. */
export async function addContactToAccount(
  prisma: Pick<PrismaClient, "targetContact">,
  data: {
    spaceId: string;
    accountId: string;
    name: string;
    role?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
    linkedinUrl?: string | undefined;
  } & Creator,
): Promise<ContactRow & { account: { name: string } }> {
  const email = data.email?.trim().toLowerCase() || null;
  const include = { account: { select: { name: true } } } as const;
  if (email) {
    const existing = await prisma.targetContact.findFirst({
      where: { accountId: data.accountId, spaceId: data.spaceId, email },
      include,
    });
    if (existing) return existing;
  }
  try {
    return await prisma.targetContact.create({
      data: {
        spaceId: data.spaceId,
        accountId: data.accountId,
        name: data.name,
        role: data.role ?? null,
        email,
        phone: data.phone ?? null,
        linkedinUrl: data.linkedinUrl ?? null,
        createdByBotId: data.createdByBotId ?? null,
        createdByUserId: data.createdByUserId ?? null,
      },
      include,
    });
  } catch (error) {
    if (!email || !isUniqueViolation(error)) throw error;
    return prisma.targetContact.findFirstOrThrow({
      where: { accountId: data.accountId, spaceId: data.spaceId, email },
      include,
    });
  }
}
