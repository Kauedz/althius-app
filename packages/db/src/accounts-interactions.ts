import type { CreateInteractionInput, Interaction, InteractionKind } from "@rakazo/contracts";
import type { AccountOpResult } from "./accounts.js";
import type { TargetInteraction as InteractionRow, PrismaClient } from "./client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

/** Most interactions one account page loads, newest first. */
export const INTERACTION_LIST_LIMIT = 200;

export function toInteractionDto(row: InteractionRow): Interaction {
  return {
    id: row.id,
    accountId: row.accountId,
    contactId: row.contactId,
    kind: row.kind as InteractionKind,
    occurredAt: row.occurredAt.toISOString(),
    note: row.note,
  };
}

/** The interactions of one account of the space, newest first. */
export async function listInteractionRows(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  accountId: string,
): Promise<InteractionRow[]> {
  return prisma.targetInteraction.findMany({
    where: { spaceId, accountId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: INTERACTION_LIST_LIMIT,
  });
}

/** An interaction goes on a live account of the space, and its contact must belong to that account. */
export async function createInteraction(
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact" | "targetInteraction">,
  spaceId: string,
  input: CreateInteractionInput,
  creator: Creator,
): Promise<AccountOpResult<InteractionRow>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true, archivedAt: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  if (account.archivedAt) return { ok: false, error: "Account is archived." };
  if (input.contactId) {
    const contact = await prisma.targetContact.findFirst({
      where: { id: input.contactId, accountId: input.accountId, spaceId },
      select: { id: true },
    });
    if (!contact) return { ok: false, error: "Contact not found on this account." };
  }
  const row = await prisma.targetInteraction.create({
    data: {
      spaceId,
      accountId: input.accountId,
      contactId: input.contactId ?? null,
      kind: input.kind,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      note: input.note || null,
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
    },
  });
  return { ok: true, value: row };
}
