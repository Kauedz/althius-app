import { ORPCError } from "@orpc/server";
import { failureKind } from "@rakazo/adapters";
import {
  listSenderAccounts,
  reconcileSenderAccounts,
  removeSenderAccount,
  runAsSystem,
  senderUnipileIds,
  startSenderAttempt,
  UNIPILE_PROVIDERS,
} from "@rakazo/db";
import { isAdmin } from "../admins.js";
import type { RouterContext } from "./context.js";

/** How long the hosted link stays valid. */
const LINK_LIFETIME_MS = 60 * 60 * 1000;

/** Where the person lands after Unipile's page: back where sequences are. */
const RETURN_PATH = "/app/sequencias";

export const UNIPILE_WEBHOOK_PATH = "/api/v1/unipile/webhook";

/**
 * Each person's own e-mail, WhatsApp and LinkedIn accounts, connected through Unipile, and the deployment-wide
 * Unipile credentials that make it possible. The credentials are saved by an admin only and never read back.
 */
export function senderAccountsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  const unavailable = () => {
    throw refuse("Unipile is not set up yet.");
  };

  return {
    senderAccounts: {
      list: authed.senderAccounts.list.handler(({ context }) =>
        listSenderAccounts(deps.prisma, context.actor.spaceId, context.actor.userId),
      ),
      connect: authed.senderAccounts.connect.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const unipile = await deps.unipile?.resolve();
        if (!unipile) return unavailable();
        const { attemptId, reconnectAccountId } = await startSenderAttempt(
          deps.prisma,
          spaceId,
          userId,
          input.channel,
          input.reconnect,
        );
        const link = await unipile.bridge
          .createAuthLink({
            attemptId,
            expiresAt: new Date(Date.now() + LINK_LIFETIME_MS),
            redirectUrl: new URL(RETURN_PATH, deps.env.webOrigin).href,
            ...(reconnectAccountId
              ? { reconnectAccountId }
              : { providers: UNIPILE_PROVIDERS[input.channel] }),
          })
          .catch(() => {
            throw new ORPCError("SERVICE_UNAVAILABLE", {
              message: "Unipile is unavailable. Try again.",
            });
          });
        return { url: link.url };
      }),
      refresh: authed.senderAccounts.refresh.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const waiting = await deps.prisma.senderAccount.findMany({
          where: { spaceId, userId, unipileAccountId: null },
          select: { id: true },
        });
        if (waiting.length > 0) {
          const unipile = await deps.unipile?.resolve();
          if (unipile) {
            try {
              const { accounts } = await unipile.bridge.listAccounts();
              // Unipile cannot call a local install, so an attempt is finished here by looking; it takes a client
              // that sees every space, since "only one is waiting" is a question about the whole deployment.
              await runAsSystem("reconcile sender accounts", () =>
                reconcileSenderAccounts(deps.prisma, spaceId, userId, accounts),
              );
            } catch {
              // The list is best effort; the webhook is the way an attempt really ends.
            }
          }
        }
        return listSenderAccounts(deps.prisma, spaceId, userId);
      }),
      disconnect: authed.senderAccounts.disconnect.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const ids = await senderUnipileIds(deps.prisma, spaceId, userId, input.channel);
        if (ids.length > 0) {
          const unipile = await deps.unipile?.resolve();
          if (!unipile) {
            throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Unipile is not set up." });
          }
          for (const id of ids) {
            // A refusal or a failure leaves the account where it is, so it can be tried again.
            await unipile.bridge.disconnectAccount(id).catch((error: unknown) => {
              throw new ORPCError("SERVICE_UNAVAILABLE", {
                message:
                  failureKind(error) === "definite_refusal"
                    ? "Unipile refused to remove the account."
                    : "Unipile is unavailable. Try again.",
              });
            });
          }
        }
        await removeSenderAccount(deps.prisma, spaceId, userId, input.channel);
        return { ok: true as const };
      }),
    },
    unipileSetup: {
      get: authed.unipileSetup.get.handler(async ({ context }) => ({
        canConfigure: await isAdmin(deps, context.actor.userId),
        configured: (await deps.unipile?.configured()) ?? false,
        webhookUrl: new URL(UNIPILE_WEBHOOK_PATH, deps.env.webOrigin).href,
      })),
      save: authed.unipileSetup.save.handler(async ({ context, input }) => {
        if (!deps.unipile || !(await isAdmin(deps, context.actor.userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Admins only" });
        }
        try {
          await deps.unipile.save(input, {
            operationId: "unipileSetup.save",
            traceId: "unipileSetup.save",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            signal: context.signal ?? new AbortController().signal,
          });
        } catch (error) {
          // The message is ours ("Could not verify these credentials"); the provider's never reaches the person.
          throw refuse(error instanceof Error ? error.message : "Could not save these credentials");
        }
        return { ok: true as const };
      }),
    },
  };
}
