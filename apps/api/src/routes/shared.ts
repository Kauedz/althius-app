import {
  computerIdleSleepEnabled,
  deploymentModelRole,
  hasHostedModelCredits,
  hostCredentialSource,
  mcpStdioAvailable,
  resolveMemberMainModel,
  sandboxIdleMs,
} from "@althius/adapters";
import type { Actor, Me } from "@althius/contracts";
import { attachmentMaxBytes, attachmentMaxCount, canonicalPiProviderId } from "@althius/contracts";
import { isSpaceOwner } from "@althius/db";
import { isAdmin } from "../admins.js";
import type { RouterDeps } from "../router.js";

export { createAdapterContext as computerContext } from "@althius/adapter-kit";

function hostCredentials(active: boolean, provider: string) {
  return active
    ? { hostCredentialProvider: provider, hostCredentialSource: hostCredentialSource(provider) }
    : { hostCredentialProvider: null, hostCredentialSource: null };
}

export async function meDto(deps: RouterDeps, actor: Actor): Promise<Me> {
  const [user, setup, admin, spaceOwner] = await Promise.all([
    deps.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: {
        email: true,
        name: true,
        timezone: true,
        signupSurvey: { select: { userId: true } },
      },
    }),
    modelSetup(deps, actor),
    isAdmin(deps, actor.userId),
    isSpaceOwner(deps.prisma, actor),
  ]);
  return {
    ticketBoardEnabled: deps.env.ticketBoardEnabled === true,
    assistantTodayViewEnabled: deps.env.assistantTodayViewEnabled === true,
    computerPrewarmV2Enabled: deps.env.computerPrewarmV2Enabled === true,
    computerCostMeteringEnabled: deps.env.computerCostMeteringEnabled === true,
    accountBackupEncryptionEnabled: deps.env.accountBackupEncryptionEnabled === true,
    publishedAppsEnabled: deps.env.publishedAppsEnabled === true,
    announcementsEnabled: deps.env.announcementsEnabled === true,
    teamMapEnabled: deps.env.teamMapEnabled === true,
    teamMapBroadcastEnabled: deps.env.teamMapBroadcastEnabled === true,
    automationsPageEnabled: deps.env.automationsPageEnabled === true,
    grokBotImportEnabled: deps.env.grokBotImportEnabled === true,
    agentImportLocalAppsEnabled: deps.env.agentImportLocalAppsEnabled === true,
    screensGridEnabled: deps.env.screensGridEnabled === true,
    marketingFlags: {
      marketingAdsDashboardEnabled: deps.env.marketingAdsDashboardEnabled === true,
      marketingPostsEnabled: deps.env.marketingPostsEnabled === true,
      marketingPostPublishingEnabled: deps.env.marketingPostPublishingEnabled === true,
      instagramEngagementEnabled: deps.env.instagramEngagementEnabled === true,
      instagramEngagementLikesEnabled: deps.env.instagramEngagementLikesEnabled === true,
    },
    phoneCallsEnabled: deps.env.phoneCallsEnabled === true,
    navLinks: deps.env.navLinks ?? [],
    maxUploadSizeBytes: attachmentMaxBytes(deps.env),
    maxAttachmentsPerMessage: attachmentMaxCount(deps.env),
    userId: actor.userId,
    email: user.email,
    name: user.name,
    spaceId: actor.spaceId,
    isDeploymentOwner: false,
    isAdmin: admin,
    isSpaceOwner: spaceOwner,
    needsModel: setup.needsModel,
    defaultProvider: canonicalPiProviderId(setup.model?.provider ?? deps.env.defaultProvider),
    defaultModel: setup.model?.modelId ?? deps.env.defaultModel,
    // Set only while the active default is the deployment's own, running on host credentials.
    ...hostCredentials(
      !setup.main &&
        !setup.settings?.defaultModelProvider &&
        Boolean(deps.env.deploymentModelHostCredentials),
      deps.env.defaultProvider,
    ),
    computerHost: computerHostFor(setup.settings?.computerHost, deps.env.sandboxProvider),
    canChooseHostComputer:
      Boolean(deps.env.desktopHostChoiceEnabled) && deps.env.sandboxProvider === "docker",
    sandboxProvider: deps.env.sandboxProvider,
    computerIdleMinutes: computerIdleMinutesFor(deps.env.sandboxProvider),
    mcpStdioEnabled:
      admin &&
      mcpStdioAvailable({
        stdioEnabled: deps.env.mcpStdioEnabled,
        allowedCommands: deps.env.mcpStdioAllowedCommands,
      }),
    avatarStyle: "organic",
    timezone: user.timezone ?? null,
    billingEnabled: Boolean(deps.billing),
    // Only billing deployments ask; self-hosted installs never see the survey.
    needsSignupSurvey: Boolean(deps.billing) && !user.signupSurvey,
    paymentWalletProvider: deps.paymentWallet
      ? { id: deps.paymentWallet.describe().id, name: deps.paymentWallet.displayName }
      : null,
  };
}

/** How long an idle cloud computer stays up, for the Computer settings copy. */
export function computerIdleMinutesFor(sandboxProvider: string): number | null {
  if (sandboxProvider === "none" || sandboxProvider === "" || sandboxProvider === "desktop") {
    return null;
  }
  if (!computerIdleSleepEnabled()) return null;
  return Math.max(1, Math.round(sandboxIdleMs() / 60_000));
}

function computerHostFor(
  stored: string | null | undefined,
  sandboxProvider: string,
): "docker" | "this-mac" | null {
  if (sandboxProvider === "desktop") return "this-mac";
  if (sandboxProvider !== "docker") return null;
  if (stored === "this-mac" || stored === "docker") return stored;
  return null;
}

/** The main model chat runs: the member's while it can run, else the deployment's. */
export async function modelSetup(deps: RouterDeps, actor: Actor) {
  const [member, settings] = await Promise.all([
    resolveMemberMainModel({ prisma: deps.prisma, secretStore: deps.secrets }, actor),
    deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
  ]);
  const main =
    member &&
    (member.credential ||
      (deps.billing?.modelCreditsEnabled &&
        (await hasHostedModelCredits(deps.prisma, actor, member.provider))))
      ? member
      : null;
  const funding = deps.billing ? await deps.billing.status(actor) : null;
  const hasDeployment =
    Boolean(deps.env.deploymentModelConfigured) &&
    (!funding?.creditPurchasesEnabled || funding.funding === "credits");
  return {
    main,
    model:
      main ??
      deploymentModelRole("main", {
        settings,
        deployment: { provider: deps.env.defaultProvider, model: deps.env.defaultModel },
      }).primary,
    settings,
    funding,
    hasDeployment,
    needsModel: deps.env.agentRuntime !== "scripted" && !main && !hasDeployment,
  };
}

export const THREAD_MESSAGE_PAGE_SIZE = 100;

/** Silence longer than this on a thread stream is indistinguishable from a dead socket. */
export const HEARTBEAT_MS = 20_000;

/** A thread stream re-checks its session at least this often while it delivers. */
export const SESSION_RECHECK_MS = 10_000;

export function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
}

export function isRecordNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "P2025");
}
