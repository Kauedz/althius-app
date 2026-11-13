import type { MemoryStore } from "@althius/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import { COMPANY_PROFILE_PATH, withIdealCompanies } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { listWonCompanies } from "@althius/db";

const ATTEMPTS = 3;

/**
 * Rebuilds the "Empresas ideais" group of the company profile from the companies the workspace won. It is the system
 * that writes it, as a consequence of a win the person was allowed to make, so it does not ask for an owner's role.
 * Rebuilding from the accounts, not appending, is what makes taking a win back and a retry both safe. Returns false
 * when the profile could not be written; the win itself stands and the next win or undo rebuilds the group.
 */
export async function syncIdealCompanies(
  deps: {
    prisma: Pick<PrismaClient, "targetAccount">;
    memory: Pick<MemoryStore, "read" | "commit">;
  },
  actor: { spaceId: string; userId: string },
): Promise<boolean> {
  const context = {
    operationId: "ideal-companies",
    traceId: "ideal-companies",
    spaceId: actor.spaceId,
    userId: actor.userId,
    signal: new AbortController().signal,
  };
  const target = { scope: "user" as const, path: COMPANY_PROFILE_PATH };
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const won = await listWonCompanies(deps.prisma, actor.spaceId);
      const current = (await deps.memory.read(target, context)).documents[0];
      const content = withIdealCompanies(current?.content ?? "", won);
      if (content === (current?.content ?? "")) return true;
      try {
        await deps.memory.commit(
          { ...target, content, expectedRevision: current?.revision ?? 0 },
          context,
        );
        return true;
      } catch (error) {
        // Someone saved the profile between the read and the write: read it again and rebuild on top.
        if (!(error instanceof Error && error.message === MEMORY_REVISION_CONFLICT_ERROR))
          throw error;
      }
    }
  } catch {
    return false;
  }
  return false;
}
