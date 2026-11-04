import type { LoginStep } from "@althius/adapters";
import { CHANNEL_NETWORK, failureKind, LOGIN_FLOW, MatrixRequestError } from "@althius/adapters";
import type { SequenceChannel } from "@althius/contracts";
import {
  connectedMailbox,
  listSenderAccounts,
  reconcileSenderAccounts,
  removeSenderAccount,
  runAsSystem,
  saveMatrixAccount,
  senderMatrixLogins,
  senderUnipileIds,
  startSenderAttempt,
  UNIPILE_PROVIDERS,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "../admins.js";
import { grantCreditsAsAdmin, listCreditsAsAdmin, setAllowanceAsAdmin } from "../credits-admin.js";
import type { RouterContext } from "./context.js";

/** How long the hosted link stays valid. */
const LINK_LIFETIME_MS = 60 * 60 * 1000;

async function requireAdminAccess(deps: Parameters<typeof isAdmin>[0], userId: string) {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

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

  const unipileOff = () => {
    throw refuse("Unipile is not set up yet.");
  };

  /** The person's accounts: the ones they connected here, and their Gmail when it came through Composio. */
  const accountsOf = async (spaceId: string, userId: string) => {
    // E-mail is the Gmail of Composio now: an old attempt through Unipile that never finished says nothing.
    const accounts = (await listSenderAccounts(deps.prisma, spaceId, userId)).filter(
      (account) => account.channel !== "email" || account.status === "connected",
    );
    if (accounts.some((account) => account.channel === "email")) return accounts;
    const mailbox = await connectedMailbox(deps.prisma, spaceId, userId);
    return mailbox ? [...accounts, mailbox] : accounts;
  };

  /** The bridge for a channel, when this deployment connects it that way. */
  const bridged = (channel: SequenceChannel) => {
    const network = CHANNEL_NETWORK[channel];
    if (!deps.matrix || !network || !deps.matrix.channels.includes(channel)) {
      throw refuse("This channel is not connected through a bridge.");
    }
    return { client: deps.matrix.client, network };
  };

  /** Where a login stands after a step; a login that finished becomes the person's account for the channel. */
  const loginState = async (
    step: LoginStep,
    channel: SequenceChannel,
    actor: { spaceId: string; userId: string },
  ) => {
    if (step.kind === "qr") {
      return { status: "qr" as const, loginId: step.loginId, stepId: step.stepId, qr: step.data };
    }
    if (step.kind === "input") {
      return {
        status: "input" as const,
        loginId: step.loginId,
        stepId: step.stepId,
        fields: step.fields,
      };
    }
    if (step.kind === "complete") {
      await saveMatrixAccount(deps.prisma, actor.spaceId, actor.userId, channel, step.loginId);
      return { status: "connected" as const };
    }
    throw refuse("This connection needs a step that is not supported.");
  };

  /** A bridge's refusal is the person's to fix; anything else is the bridge being unavailable. */
  const bridgeFailure = (error: unknown) =>
    error instanceof MatrixRequestError
      ? refuse("The connection was refused. Try again.")
      : new ORPCError("SERVICE_UNAVAILABLE", {
          message: "The connection service is unavailable. Try again.",
        });

  return {
    senderAccounts: {
      list: authed.senderAccounts.list.handler(({ context }) =>
        accountsOf(context.actor.spaceId, context.actor.userId),
      ),
      connect: authed.senderAccounts.connect.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const unipile = await deps.unipile?.resolve();
        if (!unipile) return unipileOff();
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
      bridged: authed.senderAccounts.bridged.handler(() => [...(deps.matrix?.channels ?? [])]),
      matrixStart: authed.senderAccounts.matrixStart.handler(async ({ context, input }) => {
        const { client, network } = bridged(input.channel);
        const { userId } = context.actor;
        try {
          await client.ensureUser(userId);
          const step = await client.startLogin(userId, network, LOGIN_FLOW[network]);
          return await loginState(step, input.channel, context.actor);
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      matrixWait: authed.senderAccounts.matrixWait.handler(async ({ context, input }) => {
        const { client, network } = bridged(input.channel);
        const { userId } = context.actor;
        try {
          const step = await client.waitLogin(userId, network, input.loginId, input.stepId, 20_000);
          return step
            ? await loginState(step, input.channel, context.actor)
            : { status: "waiting" as const };
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      // What the person typed goes to the bridge and nowhere else: it is not stored, logged or put in an error.
      matrixSubmit: authed.senderAccounts.matrixSubmit.handler(async ({ context, input }) => {
        const { client, network } = bridged(input.channel);
        const { userId } = context.actor;
        try {
          const step = await client.submitLogin(
            userId,
            network,
            input.loginId,
            input.stepId,
            input.values,
          );
          return await loginState(step, input.channel, context.actor);
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      matrixCancel: authed.senderAccounts.matrixCancel.handler(async ({ context, input }) => {
        const { client, network } = bridged(input.channel);
        // Cancelling something already over is not a failure.
        await client
          .cancelLogin(context.actor.userId, network, input.loginId)
          .catch(() => undefined);
        return { ok: true as const };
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
        return accountsOf(spaceId, userId);
      }),
      disconnect: authed.senderAccounts.disconnect.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const logins = await senderMatrixLogins(deps.prisma, spaceId, userId, input.channel);
        if (logins.length > 0) {
          const { client, network } = bridged(input.channel);
          for (const loginId of logins) {
            // A login the bridge no longer knows is already gone; any other failure leaves it to try again.
            await client.logout(userId, network, loginId).catch((error: unknown) => {
              if (error instanceof MatrixRequestError && error.status === 404) return;
              throw bridgeFailure(error);
            });
          }
        }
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
    enrichmentSetup: {
      get: authed.enrichmentSetup.get.handler(async ({ context }) => ({
        canConfigure: await isAdmin(deps, context.actor.userId),
        configured: (await deps.enrichment?.configured()) ?? false,
      })),
      save: authed.enrichmentSetup.save.handler(async ({ context, input }) => {
        if (!deps.enrichment || !(await isAdmin(deps, context.actor.userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Admins only" });
        }
        try {
          await deps.enrichment.save(input, {
            operationId: "enrichmentSetup.save",
            traceId: "enrichmentSetup.save",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            signal: context.signal ?? new AbortController().signal,
          });
        } catch (error) {
          // The message is ours ("Could not verify this key"); the service's never reaches the person.
          throw refuse(error instanceof Error ? error.message : "Could not save this key");
        }
        return { ok: true as const };
      }),
    },
    signupAccess: {
      list: authed.signupAccess.list.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        return { entries: (await deps.signupAllowlist?.entries()) ?? [] };
      }),
      add: authed.signupAccess.add.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        try {
          await deps.signupAllowlist?.add(input.entry, context.actor.userId);
        } catch (error) {
          throw refuse(error instanceof Error ? error.message : "Could not save this entry");
        }
        return { ok: true as const };
      }),
      remove: authed.signupAccess.remove.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        await deps.signupAllowlist?.remove(input.entry);
        return { ok: true as const };
      }),
    },
    creditsAdmin: {
      list: authed.creditsAdmin.list.handler(({ context }) =>
        listCreditsAsAdmin(deps, context.actor.userId, new Date()),
      ),
      grant: authed.creditsAdmin.grant.handler(async ({ context, input }) => {
        await grantCreditsAsAdmin(deps, context.actor.userId, input, new Date());
        return { ok: true as const };
      }),
      setAllowance: authed.creditsAdmin.setAllowance.handler(async ({ context, input }) => {
        await setAllowanceAsAdmin(deps, context.actor.userId, input);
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
