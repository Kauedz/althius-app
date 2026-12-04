// W3a: connector store API (OpenBot connector store). WhatsApp with several numbers through the Matrix bridge,
// LinkedIn through the bridge, e-mail through Composio (Gmail/Outlook) or IMAP/SMTP.
// Copiado do OpenBot: packages/contracts/src/team-protocol/whatsapp-connector-v1.ts (rotas overview, link/*,
// disconnect, senders/*, requests/answer, own-number) -> apps/api/src/routes/connector-store.ts (oRPC)
import type { AdapterContext } from "@althius/adapter-kit";
import type { LoginStep, MatrixClient, MatrixNetwork } from "@althius/adapters";
import { MatrixRequestError, verifyImapLogin, verifySmtpLogin } from "@althius/adapters";
import type {
  ConnectorLinkState,
  ConnectorMode,
  ConnectorProvider,
  ConnectorTransport,
} from "@althius/contracts";
import { domainOf, presetForDomain } from "@althius/core";
import {
  answerConnectorPairingRequest,
  connectorLinkOf,
  createConnectorLink,
  deleteConnectorLink,
  listConnectorLinks,
  removeConnectorSender,
  saveMatrixAccount,
  updateConnectorLink,
  upsertConnectorSender,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

const NETWORK_OF: Partial<Record<ConnectorProvider, MatrixNetwork>> = {
  whatsapp: "whatsapp",
  linkedin: "linkedin",
};

/** The Matrix user of one linked number: its own, so each number has its own login and rooms on the bridge. */
export function connectorMatrixUser(userId: string, linkId: string): string {
  return `${userId}-cn-${linkId}`;
}

export function connectorStoreRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  const bridgeFor = (provider: ConnectorProvider) => {
    const network = NETWORK_OF[provider];
    if (!deps.matrix || !network || !deps.matrix.channels.includes(provider as never)) return null;
    return { client: deps.matrix.client, network };
  };

  /** Turns a bridge step into the store's link state, saving the finished login on the link. */
  const stateOf = async (
    step: LoginStep,
    link: { id: string; spaceId: string; userId: string; provider: string },
    transport: ConnectorTransport,
  ): Promise<ConnectorLinkState> => {
    if (step.kind === "qr") {
      return {
        status: "qr",
        linkId: link.id,
        loginId: step.loginId,
        stepId: step.stepId,
        qr: step.data,
        transport,
      };
    }
    if (step.kind === "code") {
      return {
        status: "code",
        linkId: link.id,
        loginId: step.loginId,
        stepId: step.stepId,
        code: step.data,
        transport,
      };
    }
    if (step.kind === "input") {
      return {
        status: "input",
        linkId: link.id,
        loginId: step.loginId,
        stepId: step.stepId,
        fields: step.fields,
        transport,
      };
    }
    if (step.kind === "complete") {
      const now = new Date();
      // The bridge's login id of WhatsApp is the number itself; LinkedIn gives a profile id.
      const address =
        link.provider === "whatsapp" && /^\d{5,20}$/.test(step.loginId) ? `+${step.loginId}` : null;
      await updateConnectorLink(deps.prisma, link.spaceId, link.id, {
        status: "connected",
        loginId: step.loginId,
        transport,
        connectedAt: now,
        lastError: null,
        ...(address ? { address } : {}),
      });
      // Sequences keep sending from the person's first number: a new number never replaces it.
      if (link.provider === "whatsapp" || link.provider === "linkedin") {
        const existing = await deps.prisma.senderAccount.findFirst({
          where: {
            spaceId: link.spaceId,
            userId: link.userId,
            channel: link.provider,
            purpose: "sequence",
            status: "connected",
          },
          select: { id: true },
        });
        if (!existing) {
          await saveMatrixAccount(
            deps.prisma,
            link.spaceId,
            link.userId,
            link.provider,
            step.loginId,
            now,
          );
        }
      }
      return { status: "linked", linkId: link.id, address, transport };
    }
    return { status: "failed", linkId: link.id, error: "unsupported_step", transport };
  };

  const bridgeFailure = (error: unknown) => {
    if (error instanceof MatrixRequestError)
      return refuse("The connection was refused. Try again.");
    return new ORPCError("SERVICE_UNAVAILABLE", {
      message: "The connection service is unavailable. Try again.",
    });
  };

  const requireLink = async (actor: { spaceId: string; userId: string }, linkId: string) => {
    const link = await connectorLinkOf(deps.prisma, actor.spaceId, actor.userId, linkId);
    if (!link) throw new ORPCError("NOT_FOUND", { message: "Connection not found." });
    return link;
  };

  const secretContext = (
    actor: { spaceId: string; userId: string },
    operationId: string,
  ): AdapterContext =>
    ({
      operationId,
      traceId: operationId,
      spaceId: actor.spaceId,
      userId: actor.userId,
      signal: new AbortController().signal,
    }) as AdapterContext;

  return {
    connectorStore: {
      overview: authed.connectorStore.overview.handler(async ({ context }) => {
        const { spaceId, userId } = context.actor;
        const links = await listConnectorLinks(deps.prisma, spaceId, userId);
        // E-mail connected through Composio (Gmail/Outlook) shows in the store as one link of its own.
        const mailbox = await deps.prisma.connection.findFirst({
          where: {
            spaceId,
            userId,
            connectorId: "composio",
            provider: { in: ["gmail", "outlook"] },
            status: "connected",
          },
          select: { id: true, provider: true, displayName: true, createdAt: true },
        });
        const emailLinks = links.filter((link) => link.provider === "email");
        const providers: ConnectorProvider[] = ["whatsapp", "linkedin", "email"];
        return {
          providers: providers.map((provider) => ({
            provider,
            bridgeAvailable: bridgeFor(provider) !== null,
            fallbackAvailable: provider === "whatsapp" && deps.whatsappFallback !== undefined,
            links: [
              ...links.filter((link) => link.provider === provider),
              ...(provider === "email" &&
              mailbox &&
              !emailLinks.some((l) => l.transport === "composio")
                ? [
                    {
                      id: `composio:${mailbox.id}`,
                      provider: "email" as const,
                      mode: "personal" as const,
                      transport: "composio" as const,
                      status: "connected" as const,
                      enabled: true,
                      address: null,
                      displayName: mailbox.displayName || mailbox.provider,
                      statusReactions: false,
                      workingMessage: false,
                      connectedAt: mailbox.createdAt.toISOString(),
                      allowedSenders: [],
                      pendingRequests: [],
                    },
                  ]
                : []),
            ],
          })),
        };
      }),

      linkStart: authed.connectorStore.linkStart.handler(async ({ context, input }) => {
        const actor = context.actor;
        const mode: ConnectorMode = input.mode ?? "personal";
        const bridge = bridgeFor(input.provider);
        const link = await createConnectorLink(deps.prisma, {
          spaceId: actor.spaceId,
          userId: actor.userId,
          provider: input.provider,
          mode,
          transport: "matrix",
          riskAcceptedAt: new Date(),
        });
        const ref = {
          id: link.id,
          spaceId: actor.spaceId,
          userId: actor.userId,
          provider: input.provider,
        };
        const phone = input.phoneNumber?.replace(/[^\d]/g, "") ?? "";
        if (bridge) {
          try {
            const matrixUser = connectorMatrixUser(actor.userId, link.id);
            await bridge.client.ensureUser(matrixUser);
            const flow =
              input.provider === "whatsapp"
                ? input.method === "code"
                  ? "phone"
                  : "qr"
                : input.method === "cookies"
                  ? "cookies"
                  : "password";
            let step = await bridge.client.startLogin(matrixUser, bridge.network, flow);
            if (flow === "phone" && step.kind === "input" && phone) {
              step = await bridge.client.submitLogin(
                matrixUser,
                bridge.network,
                step.loginId,
                step.stepId,
                {
                  phone_number: `+${phone}`,
                },
              );
            }
            return await stateOf(step, ref, "matrix");
          } catch (error) {
            // The bridge failed: WhatsApp falls back to Baileys when this server has it.
            if (input.provider === "whatsapp" && deps.whatsappFallback) {
              return await startFallback(
                deps.prisma,
                deps.whatsappFallback,
                ref,
                mode,
                input.method,
                phone,
              );
            }
            await deleteConnectorLink(deps.prisma, actor.spaceId, link.id);
            throw bridgeFailure(error);
          }
        }
        if (input.provider === "whatsapp" && deps.whatsappFallback) {
          return await startFallback(
            deps.prisma,
            deps.whatsappFallback,
            ref,
            mode,
            input.method,
            phone,
          );
        }
        await deleteConnectorLink(deps.prisma, actor.spaceId, link.id);
        throw new ORPCError("SERVICE_UNAVAILABLE", {
          message: "This server has no connection for this app yet.",
        });
      }),

      linkWait: authed.connectorStore.linkWait.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        const ref = {
          id: link.id,
          spaceId: link.spaceId,
          userId: link.userId,
          provider: link.provider,
        };
        if (link.transport === "baileys" && deps.whatsappFallback) {
          return await deps.whatsappFallback.wait(ref);
        }
        const bridge = bridgeFor(link.provider as ConnectorProvider);
        if (!bridge) throw refuse("This channel is not connected through a bridge.");
        try {
          const step = await bridge.client.waitLogin(
            connectorMatrixUser(link.userId, link.id),
            bridge.network,
            input.loginId,
            input.stepId,
            20_000,
          );
          return step
            ? await stateOf(step, ref, "matrix")
            : { status: "waiting" as const, linkId: link.id, transport: "matrix" as const };
        } catch (error) {
          if (link.provider === "whatsapp" && deps.whatsappFallback) {
            await bridge.client
              .cancelLogin(connectorMatrixUser(link.userId, link.id), bridge.network, input.loginId)
              .catch(() => undefined);
            return await startFallback(
              deps.prisma,
              deps.whatsappFallback,
              ref,
              link.mode as ConnectorMode,
              "qr",
              "",
            );
          }
          throw bridgeFailure(error);
        }
      }),

      linkSubmit: authed.connectorStore.linkSubmit.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        const ref = {
          id: link.id,
          spaceId: link.spaceId,
          userId: link.userId,
          provider: link.provider,
        };
        if (link.transport === "baileys" && deps.whatsappFallback) {
          const phone = (input.values.phone_number ?? "").replace(/[^\d]/g, "");
          return await deps.whatsappFallback.requestCode(ref, phone);
        }
        const bridge = bridgeFor(link.provider as ConnectorProvider);
        if (!bridge) throw refuse("This channel is not connected through a bridge.");
        try {
          const step = await bridge.client.submitLogin(
            connectorMatrixUser(link.userId, link.id),
            bridge.network,
            input.loginId,
            input.stepId,
            input.values,
          );
          return await stateOf(step, ref, "matrix");
        } catch (error) {
          throw bridgeFailure(error);
        }
      }),

      linkCancel: authed.connectorStore.linkCancel.handler(async ({ context, input }) => {
        const link = await connectorLinkOf(
          deps.prisma,
          context.actor.spaceId,
          context.actor.userId,
          input.linkId,
        );
        if (!link) return { ok: true as const };
        const bridge = bridgeFor(link.provider as ConnectorProvider);
        if (bridge && input.loginId && link.transport === "matrix") {
          await bridge.client
            .cancelLogin(connectorMatrixUser(link.userId, link.id), bridge.network, input.loginId)
            .catch(() => undefined);
        }
        if (link.transport === "baileys")
          await deps.whatsappFallback?.cancel(link.id).catch(() => undefined);
        // A link that never finished is not kept.
        if (link.status === "pending")
          await deleteConnectorLink(deps.prisma, link.spaceId, link.id);
        return { ok: true as const };
      }),

      disconnect: authed.connectorStore.disconnect.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        const bridge = bridgeFor(link.provider as ConnectorProvider);
        if (bridge && link.loginId && link.transport === "matrix") {
          await bridge.client
            .logout(connectorMatrixUser(link.userId, link.id), bridge.network, link.loginId)
            .catch((error: unknown) => {
              if (error instanceof MatrixRequestError && error.status === 404) return;
              throw bridgeFailure(error);
            });
        }
        if (link.transport === "baileys")
          await deps.whatsappFallback?.logout(link.id).catch(() => undefined);
        // The sequence sender that used this login goes with it.
        if (link.loginId && (link.provider === "whatsapp" || link.provider === "linkedin")) {
          await deps.prisma.senderAccount.deleteMany({
            where: {
              spaceId: link.spaceId,
              userId: link.userId,
              channel: link.provider,
              purpose: "sequence",
              matrixLoginId: link.loginId,
            },
          });
        }
        await deleteConnectorLink(deps.prisma, link.spaceId, link.id);
        return { ok: true as const };
      }),

      settings: authed.connectorStore.settings.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        await updateConnectorLink(deps.prisma, link.spaceId, link.id, {
          ...(input.mode !== undefined ? { mode: input.mode } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.statusReactions !== undefined
            ? { statusReactions: input.statusReactions }
            : {}),
          ...(input.workingMessage !== undefined ? { workingMessage: input.workingMessage } : {}),
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        });
        return { ok: true as const };
      }),

      groups: authed.connectorStore.groups.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        if (link.transport === "baileys" && deps.whatsappFallback) {
          return { groups: await deps.whatsappFallback.groups(link.id).catch(() => []) };
        }
        // The Matrix bridge's provisioning API does not list the groups of a login: groups are added by their id.
        return { groups: [] };
      }),

      senderAdd: authed.connectorStore.senderAdd.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        const senderId =
          input.sender.kind === "contact" ? input.sender.id.replace(/[^\d]/g, "") : input.sender.id;
        if (!senderId) throw refuse("Type the phone number with the country code.");
        await upsertConnectorSender(deps.prisma, {
          spaceId: link.spaceId,
          linkId: link.id,
          senderId,
          kind: input.sender.kind,
          name: input.sender.name?.trim() || senderId,
        });
        return { ok: true as const };
      }),

      senderRemove: authed.connectorStore.senderRemove.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        await removeConnectorSender(deps.prisma, link.spaceId, link.id, input.senderId);
        return { ok: true as const };
      }),

      senderAccess: authed.connectorStore.senderAccess.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        await deps.prisma.connectorAllowedSender.updateMany({
          where: { spaceId: link.spaceId, linkId: link.id, senderId: input.senderId },
          data: { readOnly: input.readOnly },
        });
        return { ok: true as const };
      }),

      requestAnswer: authed.connectorStore.requestAnswer.handler(async ({ context, input }) => {
        const link = await requireLink(context.actor, input.linkId);
        const outcome = await answerConnectorPairingRequest(deps.prisma, {
          spaceId: link.spaceId,
          linkId: link.id,
          code: input.code,
          approve: input.approve,
        });
        if (outcome === "missing")
          throw new ORPCError("NOT_FOUND", { message: "This request expired." });
        return { ok: true as const };
      }),

      emailDetect: authed.connectorStore.emailDetect.handler(({ input }) => {
        const preset = presetForDomain(domainOf(input.address));
        return { preset: preset ? { ...preset, auth: preset.auth } : null };
      }),

      emailConnect: authed.connectorStore.emailConnect.handler(async ({ context, input }) => {
        const actor = context.actor;
        const username = input.username?.trim() || input.address;
        // Check the outgoing server with the password before saving anything. The password is never logged.
        const check = { username, password: input.password };
        const smtpOk = await verifySmtpLogin({ smtp: input.smtp, ...check });
        const imapOk = smtpOk ? await verifyImapLogin({ imap: input.imap, ...check }) : false;
        if (!smtpOk || imapOk === false) {
          throw refuse(
            "The e-mail server did not accept this login. Check the password and the servers.",
          );
        }
        if (imapOk === null) {
          throw new ORPCError("SERVICE_UNAVAILABLE", {
            message: "The e-mail server could not be reached. Try again.",
          });
        }
        const link = await createConnectorLink(deps.prisma, {
          spaceId: actor.spaceId,
          userId: actor.userId,
          provider: "email",
          mode: "personal",
          transport: "imap",
          status: "connected",
        });
        const stored = await deps.secrets.put(
          JSON.stringify({
            username,
            password: input.password,
            imap: input.imap,
            smtp: input.smtp,
          }),
          secretContext(actor, "connectorStore.emailConnect"),
          { recordId: `connector-email:${link.id}` },
        );
        await deps.prisma.connectorTransportState.create({
          data: {
            spaceId: actor.spaceId,
            linkId: link.id,
            key: "email-credentials",
            ciphertext: stored.ciphertext,
          },
        });
        await updateConnectorLink(deps.prisma, actor.spaceId, link.id, {
          address: input.address,
          connectedAt: new Date(),
        });
        return { ok: true as const };
      }),
    },
  };
}

type Fallback = NonNullable<RouterContext["deps"]["whatsappFallback"]>;

async function startFallback(
  prisma: RouterContext["deps"]["prisma"],
  fallback: Fallback,
  ref: { id: string; spaceId: string; userId: string; provider: string },
  mode: ConnectorMode,
  method: string,
  phone: string,
): Promise<ConnectorLinkState> {
  const state = await fallback.start(ref, {
    mode,
    method: method === "code" ? "code" : "qr",
    phoneNumber: phone || null,
  });
  await updateConnectorLink(prisma, ref.spaceId, ref.id, {
    transport: "baileys",
    loginId: null,
  });
  return { ...state, transport: "baileys" };
}

export type { MatrixClient };
