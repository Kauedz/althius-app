import {
  MatrixRequestError,
  probeMatrixUser,
  probeOnWhatsApp,
  sendProbeMessage,
} from "@althius/adapters";
import {
  PLATFORM_ACTION_CREDITS,
  PROBE_MONTHLY_LIMIT,
  type ProbeSendError,
} from "@althius/contracts";
import {
  claimProbeForSend,
  listProbes,
  markProbe,
  markProbeNoWhatsApp,
  probeAccountOf,
  probeLimitFor,
  probePhone,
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

/**
 * What the signals screen needs to turn signals on: whether Apify is connected through Composio, and the hidden-customer
 * tests, from the WhatsApp they go out of to the approval that sends each one.
 */
export function signalsSetupRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;

  /**
   * Owners and admins connect the workspace's Apify, whether of the space or of its organization (whose role can list
   * several, comma-separated); everyone sees whether it is there.
   */
  const canManage = async (spaceId: string, userId: string) => {
    const member = await deps.prisma.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: { role: true, member: { select: { role: true } } },
    });
    if (!member) return false;
    const roles = [member.role, ...(member.member?.role ?? "").split(",")].map((role) =>
      role.trim(),
    );
    return roles.includes("owner") || roles.includes("admin");
  };

  const failed = (error: ProbeSendError) => ({ ok: false as const, error });

  return {
    signalConnectors: {
      // Apify is the Composio app of that name, connected through the same flow as Gmail; the signals screen offers
      // it to owners and admins, and the collectors run its actors through whichever connection is active.
      get: authed.signalConnectors.get.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const apify = await deps.prisma.connection.findFirst({
          where: { spaceId, connectorId: "composio", provider: "apify", status: "connected" },
          select: { id: true },
        });
        const composio = await deps.integrationSettings?.resolve("composio").catch(() => undefined);
        return {
          apify: Boolean(apify),
          apifyAvailable: Boolean(composio),
          whatsappProbe: Boolean(await probeAccountOf(deps.prisma, spaceId, userId)),
          canManage: await canManage(spaceId, userId),
        };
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
      // A person approves a draft, maybe after editing it or giving another number; it goes out from their
      // hidden-customer WhatsApp once. The number is checked on WhatsApp first, so one without it costs nothing.
      approve: authed.signalProbes.approve.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const now = new Date();
        const probe = await deps.prisma.signalProbe.findFirst({
          where: { id: input.id, spaceId },
          select: { id: true, status: true, accountId: true, toPhone: true },
        });
        if (!probe) return failed("not_found");
        if (probe.status !== "proposed" && probe.status !== "no_whatsapp") {
          return failed("not_proposed");
        }
        const phone = input.phone ? probePhone(input.phone) : probe.toPhone;
        if (!phone) return failed("invalid_phone");
        if (!deps.matrix?.channels.includes("whatsapp")) return failed("no_probe_account");
        if (!(await probeAccountOf(deps.prisma, spaceId, userId)))
          return failed("no_probe_account");
        const limit = await probeLimitFor(deps.prisma, spaceId, probe.accountId, now);
        if (limit) return failed(limit);
        let onWhatsApp: boolean | null;
        try {
          onWhatsApp = await probeOnWhatsApp({ client: deps.matrix.client, userId, phone });
        } catch {
          return failed("send_failed");
        }
        if (onWhatsApp === null) return failed("no_probe_account");
        if (!onWhatsApp) {
          await markProbeNoWhatsApp(deps.prisma, {
            spaceId,
            id: probe.id,
            toPhone: phone,
            message: input.message,
          });
          return failed("no_whatsapp");
        }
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
            { spaceId, id: probe.id, userId, message: input.message, toPhone: phone },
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
            phone,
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
