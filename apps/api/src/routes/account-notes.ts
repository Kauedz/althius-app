import {
  type CrmSyncDeps,
  CrmUnavailable,
  connectedCrms,
  syncAccountNotes,
} from "@althius/adapters";
import {
  createAccountNote,
  deleteAccountNote,
  isSpaceOwner,
  listAccountNotes,
  toAccountNoteDto,
  updateAccountNote,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** What is written about an account: by hand, or read from the CRM it is in. */
export function accountNoteRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });
  const sync: CrmSyncDeps = {
    prisma: deps.prisma,
    composio: async () =>
      (await deps.integrationSettings?.resolve("composio").catch(() => undefined)) ?? undefined,
  };
  const readerOf = async (actor: Parameters<typeof isSpaceOwner>[1]) => ({
    userId: actor.userId,
    admin: await isSpaceOwner(deps.prisma, actor),
  });
  const list = async (actor: Parameters<typeof isSpaceOwner>[1], accountId: string) => {
    const reader = await readerOf(actor);
    const rows = await listAccountNotes(deps.prisma, actor.spaceId, accountId);
    return rows.map((row) => toAccountNoteDto(row, reader));
  };

  return {
    notes: {
      list: authed.notes.list.handler(async ({ context, input }) =>
        list(context.actor, input.accountId),
      ),
      create: authed.notes.create.handler(async ({ context, input }) => {
        const { actor } = context;
        const user = await deps.prisma.user.findUnique({
          where: { id: actor.userId },
          select: { name: true },
        });
        const result = await createAccountNote(deps.prisma, actor.spaceId, input, {
          userId: actor.userId,
          name: user?.name ?? "",
        });
        if (!result.ok) throw refuse(result.error);
        return toAccountNoteDto(result.value, await readerOf(actor));
      }),
      update: authed.notes.update.handler(async ({ context, input }) => {
        const { actor } = context;
        const reader = await readerOf(actor);
        const result = await updateAccountNote(deps.prisma, actor.spaceId, input, reader);
        if (!result.ok) throw refuse(result.error);
        return toAccountNoteDto(result.value, reader);
      }),
      delete: authed.notes.delete.handler(async ({ context, input }) => {
        const { actor } = context;
        const result = await deleteAccountNote(
          deps.prisma,
          actor.spaceId,
          input.id,
          await readerOf(actor),
        );
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
      sync: authed.notes.sync.handler(async ({ context, input }) => {
        const { actor } = context;
        try {
          const crms = await connectedCrms(sync, actor.spaceId, actor.userId);
          await syncAccountNotes(sync, {
            spaceId: actor.spaceId,
            accountId: input.accountId,
            crms,
          });
        } catch (error) {
          if (error instanceof CrmUnavailable) throw refuse("The CRM did not answer. Try again.");
          throw error;
        }
        return list(actor, input.accountId);
      }),
    },
  };
}
