import { CreateSequenceInput } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createSequence, listSequenceRows, toSequenceDto } from "@althius/db";
import type { AccountToolDeps } from "./account-tools.js";

type SequenceToolDeps = AccountToolDeps & { prisma: PrismaClient };

function inputError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues
    .map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message))
    .join("; ");
}

/** A bot proposes; a person approves. Nothing here activates a sequence. */
export async function sequencePropose(
  deps: SequenceToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    name: string;
    steps: unknown;
    createdByBotId?: string | undefined;
    createdByUserId: string;
  },
) {
  const parsed = CreateSequenceInput.safeParse({
    accountId: input.accountId,
    name: input.name,
    steps: input.steps,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const result = await createSequence(deps.prisma, input.spaceId, parsed.data, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  if (!result.ok) return { error: result.error };
  await deps.onAccountChange?.(input.spaceId);
  return { sequence: toSequenceDto(result.value) };
}

export async function sequenceList(
  deps: SequenceToolDeps,
  input: { spaceId: string; accountId: string },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { id: true },
  });
  if (!account) return { error: "Account not found." };
  const rows = await listSequenceRows(deps.prisma, input.spaceId, { accountId: input.accountId });
  return { sequences: rows.map(toSequenceDto) };
}
