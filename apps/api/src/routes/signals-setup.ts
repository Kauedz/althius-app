import type { SignalConnectorSettings } from "@althius/adapters";
import { MatrixRequestError, probeMatrixUser, sendProbeMessage } from "@althius/adapters";
import {
  PLATFORM_ACTION_CREDITS,
  PROBE_MONTHLY_LIMIT,
  type ProbeSendError,
} from "@althius/contracts";
import {
  claimProbeForSend,
  listProbes,
  markProbe,
  probeAccountOf,
  probeLimitFor,
  probesUsedThisMonth,
  refundPlatformCredits,
  rejectProbe,
  rememberMatrixChat,
  removeProbeAccount,
  senderMatrixLogins,
  spendPlatformCredits,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

export type SignalConnectorDeps = Pick<SignalConnectorSettings, "connected" | "save" | "remove">;

/**
 * What the signals screen needs to turn signals on: the keys a workspace adds (Apify), and the hidden-customer
 * tests, from the WhatsApp they go out of to the approval that sends each one.
 */
export function signalsSetupRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;

  /** Owners keep a workspace's keys; everyone sees whether they are there. */
  const canManage = async (spaceId: string, userId: string) => {
    const member = await deps.prisma.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: { role: true },
    });
    return member?.role === "owner";
  };

  const failed = (error: ProbeSendError) => ({ ok: false as const, error });

  return {
    signalConnectors: {
      get: authed.signalConnectors.get.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const connected = (await deps.signalConnectors?.connected(spaceId)) ?? new Set();
        return {
          apify: connected.has("apify"),
          whatsappProbe: Boolean(await probeAccountOf(deps.prisma, spaceId, userId)),
          canManage: Boolean(deps.signalConnectors) && (await canManage(spaceId, userId)),
        };
      }),
      save: authed.signalConnectors.save.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        if (!deps.signalConnectors || !(await canManage(spaceId, userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Only the workspace owner can add keys." });
        }
        try {
          await deps.signalConnectors.save(
            { spaceId, userId, connectorId: input.connectorId, token: input.token },
            {
              operationId: "signalConnectors.save",
              traceId: "signalConnectors.save",
              spaceId,
              userId,
              signal: context.signal ?? new AbortController().signal,
            },
          );
        } catch (error) {
          // The message is ours ("Could not verify this key"); the service's never reaches the person.
          throw new ORPCError("BAD_REQUEST", {
            message: error instanceof Error ? error.message : "Could not save this key",
          });
        }
        return { ok: true as const };
      }),
      remove: authed.signalConnectors.remove.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        if (!deps.signalConnectors || !(await canManage(spaceId, userId))) {
          throw new ORPCError("FORBIDDEN", {
            message: "Only the workspace owner can remove keys.",
          });
        }
        await deps.signalConnectors.remove(spaceId, input.connectorId);
        return { ok: true as const };
      }),
    },
    signalProbes: {
      setup: authed.signalProbes.setup.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const now = new Date();
        const account = await probeAccountOf(deps.prisma, spaceId, userId);
        return {
          bridged: Boolean(deps.matrix?.channels.includes("whatsapp")),
          connectedAt: account?.connectedAt ?? null,
          usedThisMonth: await probesUsedThisMonth(deps.prisma, spaceId, now),
          monthlyLimit: PROBE_MONTHLY_LIMIT,
          creditsPerTest: PLATFORM_ACTION_CREDITS["signal.probe"],
          probes: await listProbes(deps.prisma, spaceId),
        };
      }),
      // A person approves a draft, maybe after editing it; it goes out from their hidden-customer WhatsApp once.
      approve: authed.signalProbes.approve.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const now = new Date();
        const probe = await deps.prisma.signalProbe.findFirst({
          where: { id: input.id, spaceId },
          select: { id: true, status: true, accountId: true, toPhone: true },
        });
        if (!probe) return failed("not_found");
        if (probe.status !== "proposed") return failed("not_proposed");
        if (!deps.matrix?.channels.includes("whatsapp")) return failed("no_probe_account");
        if (!(await probeAccountOf(deps.prisma, spaceId, userId)))
          return failed("no_probe_account");
        const limit = await probeLimitFor(deps.prisma, spaceId, probe.accountId, now);
        if (limit) return failed(limit);
        const { organizationId } = await deps.prisma.space.findUniqueOrThrow({
          where: { id: spaceId },
          select: { organizationId: true },
        });
        const spent = await spendPlatformCredits(
          deps.prisma,
          {
            organizationId,
            credits: PLATFORM_ACTION_CREDITS["signal.probe"],
            action: "signal.probe",
            spaceId,
            userId,
            source: `probe:${probe.id}`,
          },
          now,
        );
        if (!spent.ok) return failed("no_credits");
        const refund = async () => {
          if (spent.entryId) await refundPlatformCredits(deps.prisma, spent.entryId);
        };
        if (
          !(await claimProbeForSend(
            deps.prisma,
            { spaceId, id: probe.id, userId, message: input.message },
            now,
          ))
        ) {
          await refund();
          return failed("not_proposed");
        }
        await markProbe(deps.prisma, probe.id, { creditEntryId: spent.entryId });
        try {
          await sendProbeMessage({
            client: deps.matrix.client,
            userId,
            phone: probe.toPhone,
            text: input.message,
            remember: (roomId) =>
              rememberMatrixChat(deps.prisma, {
                spaceId,
                userId,
                accountId: probe.accountId,
                contactId: null,
                roomId,
                probeId: probe.id,
              }),
          });
        } catch (error) {
          await markProbe(deps.prisma, probe.id, { status: "failed" });
          await refund();
          // The bridge's own words stay here: they can carry the number or account details.
          return failed(
            error instanceof Error && error.message === "no_probe_account"
              ? "no_probe_account"
              : "send_failed",
          );
        }
        return { ok: true };
      }),
      reject: authed.signalProbes.reject.handler(async ({ context, input }) => {
        await rejectProbe(deps.prisma, context.actor.spaceId, input.id);
        return { ok: true as const };
      }),
      disconnect: authed.signalProbes.disconnect.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const logins = await senderMatrixLogins(
          deps.prisma,
          spaceId,
          userId,
          "whatsapp",
          "signal_probe",
        );
        if (logins.length > 0 && deps.matrix) {
          for (const loginId of logins) {
            await deps.matrix.client
              .logout(probeMatrixUser(userId), "whatsapp", loginId)
              .catch((error: unknown) => {
                if (error instanceof MatrixRequestError && error.status === 404) return;
                throw new ORPCError("SERVICE_UNAVAILABLE", {
                  message: "The connection service is unavailable. Try again.",
                });
              });
          }
        }
        await removeProbeAccount(deps.prisma, spaceId, userId);
        return { ok: true as const };
      }),
    },
  };
}
