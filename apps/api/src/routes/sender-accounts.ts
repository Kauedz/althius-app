import type { CommitteeKeyApp, LoginStep } from "@althius/adapters";
import {
  CHANNEL_NETWORK,
  COMMITTEE_KEY_APPS,
  LOGIN_FLOW,
  MATRIX_LINE_USER,
  MatrixRequestError,
  probeMatrixUser,
  rejectedCommitteeKeys,
  setCommitteeKeyRejected,
  whatsappIdentifier,
} from "@althius/adapters";
import { teamInviteEmail, testEmail } from "@althius/auth";
import type { SenderPurpose, SequenceChannel } from "@althius/contracts";
import {
  LINKEDIN_COOKIES_INVALID,
  LINKEDIN_COOKIES_REJECTED,
  LINKEDIN_LOGIN_BLOCKED,
  setBrlPerUsd,
  WHATSAPP_LINE_IS_PERSONAL,
} from "@althius/contracts";
import {
  CompanyNotFoundError,
  connectedMailbox,
  listCompanies,
  listPendingInvitations,
  listSenderAccounts,
  listWaitlist,
  markMatrixAccountAttention,
  matrixLoginFor,
  personalWhatsappLogin,
  providerCostSettings,
  provisionCompany,
  removeFromWaitlist,
  removeSenderAccount,
  renewInvitationToSend,
  saveMatrixAccount,
  saveProviderCostSettings,
  senderMatrixLogins,
  updateCompany,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { canManageSpaceConnections, isAdmin } from "../admins.js";
import { listApiBalancesAsAdmin } from "../api-balances.js";
import {
  createCreditCodeAsAdmin,
  grantCreditsAsAdmin,
  listCreditsAsAdmin,
  setAllowanceAsAdmin,
  setCostCapAsAdmin,
} from "../credits-admin.js";
import { deliverEmail, emailDelivers, emailMode } from "../invite-delivery.js";
import {
  getMetaAdLibraryIndexStatusAsAdmin,
  requestMetaAdLibraryIndexAsAdmin,
} from "../meta-ad-library-index-admin.js";
import {
  deleteOrganizationWithAccounts,
  OrganizationDeletionError,
} from "../organization-deletion.js";
import type { RouterContext } from "./context.js";

/** The Dono or an admin of the space connects its own providers (with the workspace's own keys). */
async function requireSpaceConnectionsAccess(
  deps: Parameters<typeof isAdmin>[0],
  actor: { userId: string; spaceId: string },
) {
  if (!(await canManageSpaceConnections(deps, actor)))
    throw new ORPCError("FORBIDDEN", { message: "Só o Dono do espaço conecta os provedores." });
}

async function requireAdminAccess(deps: Parameters<typeof isAdmin>[0], userId: string) {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

/**
 * Each person's own e-mail, WhatsApp and LinkedIn accounts used to send sequences: Gmail through Composio, WhatsApp
 * and LinkedIn through the Matrix bridges.
 */
/** The providers kept with the workspace's own key, which the service can turn away. */
function isKeyApp(provider: string): provider is CommitteeKeyApp {
  return (COMMITTEE_KEY_APPS as readonly string[]).includes(provider);
}

export function senderAccountsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  /** The person's accounts: the ones they connected here, and their Gmail when it came through Composio. */
  const accountsOf = async (spaceId: string, userId: string) => {
    // E-mail is the Gmail of Composio now: an unfinished legacy attempt says nothing.
    const rawAccounts = (await listSenderAccounts(deps.prisma, spaceId, userId)).filter(
      (account) => account.channel !== "email" || account.status === "connected",
    );
    const accounts = await Promise.all(
      rawAccounts.map(async (account) => {
        const network = CHANNEL_NETWORK[account.channel];
        if (
          account.status === "connected" &&
          network &&
          deps.matrix?.channels.includes(account.channel) &&
          typeof deps.matrix.client?.logins === "function"
        ) {
          try {
            const liveLogins = await deps.matrix.client.logins(userId, network);
            if (liveLogins.length === 0) {
              if (typeof deps.prisma.senderAccount?.updateMany === "function") {
                await markMatrixAccountAttention(deps.prisma, spaceId, userId, account.channel);
              }
              return { ...account, status: "attention" as const };
            }
          } catch {
            // Transient bridge failure: leave current state untouched.
          }
        }
        return account;
      }),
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

  /**
   * The Matrix user a login runs as. The hidden-customer WhatsApp has a user of its own, so its login and chats never
   * mix with the sequences'; it is WhatsApp only.
   */
  const matrixUserFor = (userId: string, channel: SequenceChannel, purpose?: SenderPurpose) => {
    if (purpose === "bot_line") {
      if (channel !== "whatsapp") throw refuse("The line for talking to bots is WhatsApp only.");
      return MATRIX_LINE_USER;
    }
    if (purpose !== "signal_probe") return userId;
    if (channel !== "whatsapp") throw refuse("The hidden-customer test connects WhatsApp only.");
    return probeMatrixUser(userId);
  };

  /** Where a login stands after a step; a login that finished becomes the person's account for the channel. */
  const loginState = async (
    step: LoginStep,
    channel: SequenceChannel,
    actor: { spaceId: string; userId: string },
    purpose: SenderPurpose = "sequence",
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
      // The bots' line must be a number of its own: someone's own WhatsApp could never message itself to reach them.
      if (purpose === "bot_line" && (await personalWhatsappLogin(deps.prisma, step.loginId))) {
        await deps.matrix?.client
          .logout(MATRIX_LINE_USER, "whatsapp", step.loginId)
          .catch(() => undefined);
        throw new ORPCError(WHATSAPP_LINE_IS_PERSONAL, {
          status: 400,
          message:
            "This number is already someone's own WhatsApp here. Connect another number for the bots.",
        });
      }
      await saveMatrixAccount(
        deps.prisma,
        actor.spaceId,
        actor.userId,
        channel,
        step.loginId,
        new Date(),
        purpose,
      );
      // The deployment's WhatsApp line starts answering at once, in every process.
      if (purpose === "bot_line") await deps.reloadMessaging?.();
      return { status: "connected" as const };
    }
    throw refuse("This connection needs a step that is not supported.");
  };

  /** A bridge's refusal is the person's to fix; anything else is the bridge being unavailable. */
  const bridgeFailure = (error: unknown) => {
    if (error instanceof MatrixRequestError) {
      if (
        error.code === LINKEDIN_COOKIES_INVALID ||
        error.code === LINKEDIN_COOKIES_REJECTED ||
        error.code === LINKEDIN_LOGIN_BLOCKED
      ) {
        return new ORPCError(error.code, { status: 400, message: error.message });
      }
      return refuse("The connection was refused. Try again.");
    }
    return new ORPCError("SERVICE_UNAVAILABLE", {
      message: "The connection service is unavailable. Try again.",
    });
  };

  return {
    senderAccounts: {
      list: authed.senderAccounts.list.handler(({ context }) =>
        accountsOf(context.actor.spaceId, context.actor.userId),
      ),
      bridged: authed.senderAccounts.bridged.handler(() => [...(deps.matrix?.channels ?? [])]),
      matrixStart: authed.senderAccounts.matrixStart.handler(async ({ context, input }) => {
        if (input.purpose === "bot_line") await requireAdminAccess(deps, context.actor.userId);
        const { client, network } = bridged(input.channel);
        const userId = matrixUserFor(context.actor.userId, input.channel, input.purpose);
        try {
          await client.ensureUser(userId);
          const step = await client.startLogin(userId, network, input.flow ?? LOGIN_FLOW[network]);
          return await loginState(step, input.channel, context.actor, input.purpose);
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      matrixWait: authed.senderAccounts.matrixWait.handler(async ({ context, input }) => {
        if (input.purpose === "bot_line") await requireAdminAccess(deps, context.actor.userId);
        const { client, network } = bridged(input.channel);
        const userId = matrixUserFor(context.actor.userId, input.channel, input.purpose);
        try {
          const step = await client.waitLogin(userId, network, input.loginId, input.stepId, 20_000);
          return step
            ? await loginState(step, input.channel, context.actor, input.purpose)
            : { status: "waiting" as const };
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      // What the person typed goes to the bridge and nowhere else: it is not stored, logged or put in an error.
      matrixSubmit: authed.senderAccounts.matrixSubmit.handler(async ({ context, input }) => {
        if (input.purpose === "bot_line") await requireAdminAccess(deps, context.actor.userId);
        const { client, network } = bridged(input.channel);
        const userId = matrixUserFor(context.actor.userId, input.channel, input.purpose);
        try {
          const step = await client.submitLogin(
            userId,
            network,
            input.loginId,
            input.stepId,
            input.values,
          );
          return await loginState(step, input.channel, context.actor, input.purpose);
        } catch (error) {
          if (error instanceof ORPCError) throw error;
          throw bridgeFailure(error);
        }
      }),
      matrixCancel: authed.senderAccounts.matrixCancel.handler(async ({ context, input }) => {
        if (input.purpose === "bot_line") await requireAdminAccess(deps, context.actor.userId);
        const { client, network } = bridged(input.channel);
        // Cancelling something already over is not a failure.
        await client
          .cancelLogin(
            matrixUserFor(context.actor.userId, input.channel, input.purpose),
            network,
            input.loginId,
          )
          .catch(() => undefined);
        return { ok: true as const };
      }),
      refresh: authed.senderAccounts.refresh.handler(async ({ context }) =>
        accountsOf(context.actor.spaceId, context.actor.userId),
      ),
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
        await removeSenderAccount(deps.prisma, spaceId, userId, input.channel);
        return { ok: true as const };
      }),
      validateWhatsapp: authed.senderAccounts.validateWhatsapp.handler(
        async ({ context, input }) => {
          const result = await (async () => {
            const identifier = whatsappIdentifier(input.phone);
            if (!identifier) return { status: "invalid" as const, identifier: null };
            if (!deps.matrix?.channels.includes("whatsapp")) {
              return { status: "no_account" as const, identifier };
            }
            const { spaceId, userId } = context.actor;
            const senderLogin = await matrixLoginFor(deps.prisma, spaceId, userId, "whatsapp");
            const probeLogin = senderLogin
              ? null
              : await matrixLoginFor(deps.prisma, spaceId, userId, "whatsapp", "signal_probe");
            const matrixUser = senderLogin ? userId : probeMatrixUser(userId);
            const candidateLogin = senderLogin ?? probeLogin;
            if (!candidateLogin) return { status: "no_account" as const, identifier };
            const liveLogins = await deps.matrix.client
              .logins(matrixUser, "whatsapp")
              .catch(() => [candidateLogin]);
            const loginId = liveLogins.includes(candidateLogin) ? candidateLogin : liveLogins[0];
            if (!loginId) {
              if (senderLogin && typeof deps.prisma.senderAccount?.updateMany === "function") {
                await markMatrixAccountAttention(deps.prisma, spaceId, userId, "whatsapp");
              }
              return { status: "no_account" as const, identifier };
            }
            try {
              const valid = await deps.matrix.client.resolveIdentifier(
                matrixUser,
                "whatsapp",
                loginId,
                identifier,
              );
              return { status: valid ? ("valid" as const) : ("unavailable" as const), identifier };
            } catch (error) {
              if (
                error instanceof MatrixRequestError &&
                error.status >= 400 &&
                error.status < 500
              ) {
                return { status: "unavailable" as const, identifier };
              }
              throw bridgeFailure(error);
            }
          })();
          // A definite answer is kept on the contact it was asked for, so a sequence can tell who is on WhatsApp.
          if (input.contactId && (result.status === "valid" || result.status === "unavailable")) {
            await deps.prisma.targetContact.updateMany({
              where: { id: input.contactId, spaceId: context.actor.spaceId, phone: input.phone },
              data: { whatsappStatus: result.status, whatsappCheckedAt: new Date() },
            });
          }
          return result;
        },
      ),
    },
    enrichmentSetup: {
      get: authed.enrichmentSetup.get.handler(async ({ context }) => ({
        canConfigure: await isAdmin(deps, context.actor.userId),
        configured: (await deps.enrichment?.configured()) ?? false,
        secondConfigured: (await deps.secondEnrichment?.configured()) ?? false,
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
      saveSecond: authed.enrichmentSetup.saveSecond.handler(async ({ context, input }) => {
        if (!deps.secondEnrichment || !(await isAdmin(deps, context.actor.userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Admins only" });
        }
        try {
          await deps.secondEnrichment.save(input, {
            operationId: "enrichmentSetup.saveSecond",
            traceId: "enrichmentSetup.saveSecond",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            signal: context.signal ?? new AbortController().signal,
          });
        } catch (error) {
          throw refuse(error instanceof Error ? error.message : "Could not save this key");
        }
        return { ok: true as const };
      }),
      remove: authed.enrichmentSetup.remove.handler(async ({ context }) => {
        if (!deps.enrichment || !(await isAdmin(deps, context.actor.userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Admins only" });
        }
        await deps.enrichment.remove();
        return { ok: true as const };
      }),
      removeSecond: authed.enrichmentSetup.removeSecond.handler(async ({ context }) => {
        if (!deps.secondEnrichment || !(await isAdmin(deps, context.actor.userId))) {
          throw new ORPCError("FORBIDDEN", { message: "Admins only" });
        }
        await deps.secondEnrichment.remove();
        return { ok: true as const };
      }),
      workspaceTregStatus: authed.enrichmentSetup.workspaceTregStatus.handler(
        async ({ context }) => ({
          configured: (await deps.workspaceTreg?.configured(context.actor.spaceId)) ?? false,
        }),
      ),
      saveWorkspaceTreg: authed.enrichmentSetup.saveWorkspaceTreg.handler(
        async ({ context, input }) => {
          await requireSpaceConnectionsAccess(deps, context.actor);
          if (!deps.workspaceTreg) {
            throw refuse("Workspace Treg.to connector is not available");
          }
          try {
            await deps.workspaceTreg.save(context.actor.spaceId, input, {
              operationId: "enrichmentSetup.saveWorkspaceTreg",
              traceId: "enrichmentSetup.saveWorkspaceTreg",
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              signal: context.signal ?? new AbortController().signal,
            });
          } catch {
            throw refuse("Could not save this key");
          }
          return { ok: true as const };
        },
      ),
      removeWorkspaceTreg: authed.enrichmentSetup.removeWorkspaceTreg.handler(
        async ({ context }) => {
          await requireSpaceConnectionsAccess(deps, context.actor);
          if (!deps.workspaceTreg) {
            throw refuse("Workspace Treg.to connector is not available");
          }
          try {
            await deps.workspaceTreg.remove(context.actor.spaceId);
            await setCommitteeKeyRejected(deps.prisma, "treg", context.actor.spaceId, false).catch(
              () => undefined,
            );
          } catch {
            throw refuse("Could not remove this key");
          }
          return { ok: true as const };
        },
      ),
      workspaceCommitteeProvidersStatus:
        authed.enrichmentSetup.workspaceCommitteeProvidersStatus.handler(async ({ context }) => {
          const spaceId = context.actor.spaceId;
          const [treg, kipflow, speedio, driva, lusha, tomba] = await Promise.all([
            deps.workspaceTreg?.configured(spaceId) ?? false,
            deps.workspaceKipflow?.configured(spaceId) ?? false,
            deps.workspaceSpeedio?.configured(spaceId) ?? false,
            deps.workspaceDriva?.configured(spaceId) ?? false,
            deps.workspaceDirect?.configured("lusha", spaceId) ?? false,
            deps.workspaceDirect?.configured("tomba", spaceId) ?? false,
          ]);
          // A key the service has turned away since it was saved: it needs connecting again.
          const rejected = await rejectedCommitteeKeys(deps.prisma, spaceId).catch(
            () => new Set<string>(),
          );
          return {
            treg,
            kipflow,
            speedio,
            driva,
            lusha,
            tomba,
            rejected: Object.fromEntries([...rejected].map((app) => [app, true])),
          };
        }),
      saveWorkspaceCommitteeProvider: authed.enrichmentSetup.saveWorkspaceCommitteeProvider.handler(
        async ({ context, input }) => {
          await requireSpaceConnectionsAccess(deps, context.actor);
          const adapterContext = {
            operationId: "enrichmentSetup.saveWorkspaceCommitteeProvider",
            traceId: "enrichmentSetup.saveWorkspaceCommitteeProvider",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            signal: context.signal ?? new AbortController().signal,
          };
          try {
            if (input.provider === "treg") {
              if (!deps.workspaceTreg) throw refuse("Workspace Treg.to connector is not available");
              await deps.workspaceTreg.save(
                context.actor.spaceId,
                { token: input.token },
                adapterContext,
              );
            } else if (input.provider === "kipflow") {
              if (!deps.workspaceKipflow)
                throw refuse("Workspace Kipflow connector is not available");
              await deps.workspaceKipflow.save(
                context.actor.spaceId,
                { token: input.token },
                adapterContext,
              );
            } else if (input.provider === "speedio") {
              if (!deps.workspaceSpeedio)
                throw refuse("Workspace Speedio connector is not available");
              await deps.workspaceSpeedio.save(
                context.actor.spaceId,
                { username: input.username, password: input.password },
                adapterContext,
              );
            } else if (input.provider === "lusha" || input.provider === "tomba") {
              if (!deps.workspaceDirect)
                throw refuse("Workspace direct connector is not available");
              await deps.workspaceDirect.save(
                input.provider,
                context.actor.spaceId,
                {
                  token: input.token,
                  ...(input.provider === "tomba" ? { secret: input.secret } : {}),
                },
                adapterContext,
              );
            } else {
              if (!deps.workspaceDriva)
                throw refuse("Workspace Driva.io connector is not available");
              await deps.workspaceDriva.save(
                context.actor.spaceId,
                { token: input.token },
                adapterContext,
              );
            }
          } catch (error) {
            if (error instanceof ORPCError) throw error;
            throw refuse("Could not save credentials");
          }
          // A key the service accepted just now is no longer one it turned away.
          if (isKeyApp(input.provider)) {
            await setCommitteeKeyRejected(
              deps.prisma,
              input.provider,
              context.actor.spaceId,
              false,
            ).catch(() => undefined);
          }
          return { ok: true as const };
        },
      ),
      removeWorkspaceCommitteeProvider:
        authed.enrichmentSetup.removeWorkspaceCommitteeProvider.handler(
          async ({ context, input }) => {
            await requireSpaceConnectionsAccess(deps, context.actor);
            const spaceId = context.actor.spaceId;
            try {
              if (input.provider === "lusha" || input.provider === "tomba")
                await deps.workspaceDirect?.remove(input.provider, spaceId);
              else if (input.provider === "treg") await deps.workspaceTreg?.remove(spaceId);
              else if (input.provider === "kipflow") await deps.workspaceKipflow?.remove(spaceId);
              else if (input.provider === "speedio") await deps.workspaceSpeedio?.remove(spaceId);
              else await deps.workspaceDriva?.remove(spaceId);
            } catch {
              throw refuse("Could not remove credentials");
            }
            if (isKeyApp(input.provider)) {
              await setCommitteeKeyRejected(deps.prisma, input.provider, spaceId, false).catch(
                () => undefined,
              );
            }
            return { ok: true as const };
          },
        ),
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
      waitlist: authed.signupAccess.waitlist.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        const rows = await listWaitlist(deps.prisma);
        return {
          entries: rows.map((row) => ({
            email: row.email,
            attempts: row.attempts,
            lastAttemptAt: row.lastAttemptAt.toISOString(),
          })),
        };
      }),
      approve: authed.signupAccess.approve.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        try {
          await deps.signupAllowlist?.add(input.email, context.actor.userId);
        } catch (error) {
          throw refuse(error instanceof Error ? error.message : "Could not save this entry");
        }
        await removeFromWaitlist(deps.prisma, input.email);
        return { ok: true as const };
      }),
      dismiss: authed.signupAccess.dismiss.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        await removeFromWaitlist(deps.prisma, input.email);
        return { ok: true as const };
      }),
    },
    costSettings: {
      get: authed.costSettings.get.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        const settings = await providerCostSettings(deps.prisma);
        return { brlPerUsd: settings.brlPerUsd, capBrl: settings.capBrlCents / 100 };
      }),
      save: authed.costSettings.save.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        await saveProviderCostSettings(deps.prisma, {
          ...(input.brlPerUsd !== undefined ? { brlPerUsd: input.brlPerUsd } : {}),
          ...(input.capBrl !== undefined ? { capBrlCents: Math.round(input.capBrl * 100) } : {}),
        });
        // This process uses the new rate at once; the others read it within their refresh.
        if (input.brlPerUsd !== undefined) setBrlPerUsd(input.brlPerUsd);
        return { ok: true as const };
      }),
    },
    apiBalances: {
      list: authed.apiBalances.list.handler(({ context }) =>
        listApiBalancesAsAdmin(deps, context.actor.userId),
      ),
    },
    metaAdLibraryIndex: {
      status: authed.metaAdLibraryIndex.status.handler(({ context }) =>
        getMetaAdLibraryIndexStatusAsAdmin(deps, context.actor.userId),
      ),
      request: authed.metaAdLibraryIndex.request.handler(({ context, input }) =>
        requestMetaAdLibraryIndexAsAdmin(deps, context.actor.userId, input.segment),
      ),
    },
    creditsAdmin: {
      setCostCap: authed.creditsAdmin.setCostCap.handler(async ({ context, input }) => {
        await setCostCapAsAdmin(deps, context.actor.userId, input);
        return { ok: true as const };
      }),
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
      createCode: authed.creditsAdmin.createCode.handler(({ context, input }) =>
        createCreditCodeAsAdmin(deps, context.actor.userId, input, new Date()),
      ),
    },
    companiesAdmin: {
      create: authed.companiesAdmin.create.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        const result = await provisionCompany(deps.prisma, {
          companyName: input.name,
          adminEmail: input.email,
          seats: input.seats,
          inviterUserId: context.actor.userId,
        });
        let inviteUrl: string | undefined;
        let emailSent = false;
        if (result.invitationId) {
          const acceptUrl = new URL(`/invite/${result.invitationId}`, deps.env.webOrigin).href;
          const inviter = await deps.prisma.user.findUnique({
            where: { id: context.actor.userId },
            select: { name: true },
          });
          emailSent = await deliverEmail(deps.email, () =>
            teamInviteEmail(input.email, {
              inviterName: inviter?.name ?? context.actor.email,
              organizationName: input.name,
              role: "owner",
              acceptUrl,
            }),
          );
          // When the e-mail did not go out, the link is how the owner still gets in.
          if (!emailSent) inviteUrl = acceptUrl;
        }
        return {
          ...result,
          emailSent,
          ...(inviteUrl ? { inviteUrl } : {}),
        };
      }),
      pendingInvitations: authed.companiesAdmin.pendingInvitations.handler(
        async ({ context, input }) => {
          await requireAdminAccess(deps, context.actor.userId);
          return listPendingInvitations(deps.prisma, input.organizationId);
        },
      ),
      resendInvitation: authed.companiesAdmin.resendInvitation.handler(
        async ({ context, input }) => {
          await requireAdminAccess(deps, context.actor.userId);
          const invitation = await renewInvitationToSend(deps.prisma, input.invitationId);
          if (!invitation) throw new ORPCError("NOT_FOUND", { message: "Invitation not found" });
          const acceptUrl = new URL(`/invite/${invitation.id}`, deps.env.webOrigin).href;
          const inviter = await deps.prisma.user.findUnique({
            where: { id: invitation.inviterId },
            select: { name: true },
          });
          const emailSent = await deliverEmail(deps.email, () =>
            teamInviteEmail(invitation.email, {
              inviterName: inviter?.name ?? context.actor.email,
              organizationName: invitation.organizationName,
              role: invitation.role,
              acceptUrl,
            }),
          );
          return { emailSent, inviteUrl: acceptUrl };
        },
      ),
      list: authed.companiesAdmin.list.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        return listCompanies(deps.prisma);
      }),
      update: authed.companiesAdmin.update.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        try {
          await updateCompany(deps.prisma, input);
        } catch (error) {
          if (error instanceof CompanyNotFoundError) {
            throw new ORPCError("NOT_FOUND", { message: error.message });
          }
          throw error;
        }
        return { ok: true as const };
      }),
      remove: authed.companiesAdmin.remove.handler(async ({ context, input }) => {
        await requireAdminAccess(deps, context.actor.userId);
        const { deleteAccount } = deps;
        if (!deleteAccount) throw refuse("Deleting a workspace is not available here.");
        try {
          const { deletedAccounts } = await deleteOrganizationWithAccounts(
            { prisma: deps.prisma, deleteAccount },
            {
              organizationId: input.organizationId,
              name: input.name,
              operatorUserId: context.actor.userId,
            },
          );
          return { ok: true as const, deletedAccounts };
        } catch (error) {
          if (error instanceof OrganizationDeletionError) {
            if (error.failure === "not_found") {
              throw new ORPCError("NOT_FOUND", { message: error.message });
            }
            throw refuse(error.message);
          }
          throw error;
        }
      }),
    },
    emailAdmin: {
      status: authed.emailAdmin.status.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        return {
          provider: emailMode(deps.email),
          delivers: emailDelivers(deps.email),
          from: deps.env.emailFrom ?? null,
        };
      }),
      sendTest: authed.emailAdmin.sendTest.handler(async ({ context }) => {
        await requireAdminAccess(deps, context.actor.userId);
        const to = context.actor.email;
        const emailSent = await deliverEmail(deps.email, () => testEmail(to));
        return { emailSent, to };
      }),
    },
  };
}
