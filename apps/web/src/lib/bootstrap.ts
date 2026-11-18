import type { AppBootstrap, MarketingFlags } from "@althius/contracts";
import {
  ATTACHMENT_MAX_BYTES,
  anyMarketingFeatureEnabled,
  attachmentMaxBytes,
  DEFAULT_MARKETING_FLAGS,
} from "@althius/contracts";
import { displayIdentityResult } from "@althius/core";
import { initialBootstrapTarget } from "./bootstrap-target";
import { identityLabels } from "./identity-display";
import { markOnce } from "./performance";
import { rpc, selectedSpaceId } from "./rpc";

let ticketBoardEnabled = false;
let todayViewEnabled = false;
let computerPrewarmV2Enabled = false;
let computerCostMeteringEnabled = false;
let accountBackupEncryptionEnabled = false;
let publishedAppsEnabled = false;
let announcementsEnabled = false;
let teamMapEnabled = false;
let teamMapBroadcastEnabled = false;
let automationsPageEnabled = false;
let grokBotImportEnabled = false;
let agentImportLocalAppsEnabled = false;
let screensGridEnabled = false;
let marketingFlags: MarketingFlags = { ...DEFAULT_MARKETING_FLAGS };
let maxUploadSizeBytes = ATTACHMENT_MAX_BYTES;
export function getMaxUploadSizeBytes() {
  return maxUploadSizeBytes;
}
const capabilityListeners = new Set<() => void>();
export function getTicketBoardEnabled() {
  return ticketBoardEnabled;
}
export function getTodayViewEnabled() {
  return todayViewEnabled;
}
export function getComputerPrewarmV2Enabled() {
  return computerPrewarmV2Enabled;
}
export function getComputerCostMeteringEnabled() {
  return computerCostMeteringEnabled;
}
export function getAccountBackupEncryptionEnabled() {
  return accountBackupEncryptionEnabled;
}
export function getPublishedAppsEnabled() {
  return publishedAppsEnabled;
}
export function getAnnouncementsEnabled() {
  return announcementsEnabled;
}
export function getTeamMapEnabled() {
  return teamMapEnabled;
}
export function getTeamMapBroadcastEnabled() {
  return teamMapBroadcastEnabled;
}
export function getAutomationsPageEnabled() {
  return automationsPageEnabled;
}
export function getGrokBotImportEnabled() {
  return grokBotImportEnabled;
}
export function getAgentImportLocalAppsEnabled() {
  return agentImportLocalAppsEnabled;
}
export function getScreensGridEnabled() {
  return screensGridEnabled;
}
export function getMarketingFlags(): MarketingFlags {
  return marketingFlags;
}
export function isAnyMarketingEnabled(): boolean {
  return anyMarketingFeatureEnabled(marketingFlags);
}
export function subscribeTicketBoardEnabled(listener: () => void) {
  capabilityListeners.add(listener);
  return () => {
    capabilityListeners.delete(listener);
  };
}
export const subscribeTodayViewEnabled = subscribeTicketBoardEnabled;
export const subscribeComputerPrewarmV2Enabled = subscribeTicketBoardEnabled;
export const subscribeComputerCostMeteringEnabled = subscribeTicketBoardEnabled;
export const subscribeAccountBackupEncryptionEnabled = subscribeTicketBoardEnabled;
export const subscribePublishedAppsEnabled = subscribeTicketBoardEnabled;
export const subscribeAnnouncementsEnabled = subscribeTicketBoardEnabled;
export const subscribeTeamMapEnabled = subscribeTicketBoardEnabled;
export const subscribeAutomationsPageEnabled = subscribeTicketBoardEnabled;
export const subscribeGrokBotImportEnabled = subscribeTicketBoardEnabled;
export const subscribeAgentImportLocalAppsEnabled = subscribeTicketBoardEnabled;
export const subscribeScreensGridEnabled = subscribeTicketBoardEnabled;
export const subscribeMarketingFlags = subscribeTicketBoardEnabled;

let primedBootstrap: {
  botId?: string;
  spaceId?: string;
  promise: Promise<AppBootstrap>;
  /** What this space showed last time, painted while the fresh bootstrap loads. */
  seed?: AppBootstrap;
} | null = null;

const initialTarget =
  typeof window !== "undefined"
    ? initialBootstrapTarget(window.location.pathname, Boolean(window.althiusDesktop))
    : null;
if (initialTarget) {
  const { botId } = initialTarget;
  const promise = requestBootstrap(botId);
  // Authentication can redirect before Shell consumes this speculative request.
  // Register a rejection handler immediately while preserving rejection for a consumer.
  void promise.catch(() => undefined);
  primedBootstrap = { botId, promise };
}

/** The speculative first-load bootstrap, left in place for the shell to take. */
export function peekInitialBootstrap(): Promise<AppBootstrap> | undefined {
  // Only the speculative first load may be shared with the subscription gate.
  return primedBootstrap?.spaceId === undefined ? primedBootstrap?.promise : undefined;
}

function primedFor(botId: string | undefined) {
  const primed = primedBootstrap;
  return primed &&
    primed.botId === botId &&
    (primed.spaceId === undefined || primed.spaceId === selectedSpaceId())
    ? primed
    : null;
}

/** The cached bootstrap a revisited space opens with, if the switch had one. */
export function peekBootstrapSeed(botId?: string): AppBootstrap | undefined {
  return primedFor(botId)?.seed;
}

export function takeInitialBootstrap(botId?: string) {
  const primed = primedFor(botId);
  primedBootstrap = null;
  if (primed) {
    if (primed.seed) applyCapabilities(primed.seed);
    return (
      primed.spaceId === undefined ? primed.promise : primed.promise.then(applyCapabilities)
    ).then(
      (value) => displayIdentityResult(["bootstrap"], value, identityLabels()) as AppBootstrap,
    );
  }
  return requestBootstrap(botId);
}

/**
 * Loads another space's bootstrap without selecting that space, and leaves it
 * for the shell to take once the space is selected. Rejects on failure so the
 * caller can fall back to a full reload. A `seed` from an earlier visit lets the
 * shell paint at once while this request refreshes it.
 */
export function primeSpaceBootstrap(
  spaceId: string,
  botId?: string,
  seed?: AppBootstrap,
): Promise<AppBootstrap> {
  const promise = requestBootstrap(botId, spaceId);
  void promise.catch(() => undefined);
  primedBootstrap = { botId, spaceId, promise, seed };
  return promise;
}

/** Drops a primed bootstrap nobody will take, so a later shell cannot take another space's. */
export function discardPrimedBootstrap(promise: Promise<AppBootstrap>): void {
  if (primedBootstrap?.promise === promise) primedBootstrap = null;
}

function requestBootstrap(botId?: string, spaceId?: string) {
  markOnce("rk:renderer:bootstrap-request-start");
  const input = botId ? { botId } : {};
  const request = spaceId ? rpc.bootstrap(input, { context: { spaceId } }) : rpc.bootstrap(input);
  return request.then((bootstrap) => {
    markOnce("rk:renderer:bootstrap-response");
    return spaceId === undefined ? applyCapabilities(bootstrap) : bootstrap;
  });
}

function applyCapabilities(bootstrap: AppBootstrap): AppBootstrap {
  ticketBoardEnabled = bootstrap.me.ticketBoardEnabled;
  todayViewEnabled = Boolean(bootstrap.me.assistantTodayViewEnabled);
  computerPrewarmV2Enabled = Boolean(bootstrap.me.computerPrewarmV2Enabled);
  computerCostMeteringEnabled = Boolean(bootstrap.me.computerCostMeteringEnabled);
  accountBackupEncryptionEnabled = Boolean(bootstrap.me.accountBackupEncryptionEnabled);
  publishedAppsEnabled = Boolean(bootstrap.me.publishedAppsEnabled);
  announcementsEnabled = Boolean(bootstrap.me.announcementsEnabled);
  teamMapEnabled = Boolean(bootstrap.me.teamMapEnabled);
  teamMapBroadcastEnabled = Boolean(bootstrap.me.teamMapBroadcastEnabled);
  automationsPageEnabled = Boolean(bootstrap.me.automationsPageEnabled);
  grokBotImportEnabled = Boolean(bootstrap.me.grokBotImportEnabled);
  agentImportLocalAppsEnabled = Boolean(bootstrap.me.agentImportLocalAppsEnabled);
  screensGridEnabled = Boolean(bootstrap.me.screensGridEnabled);
  marketingFlags = bootstrap.me.marketingFlags ?? { ...DEFAULT_MARKETING_FLAGS };
  maxUploadSizeBytes = attachmentMaxBytes(bootstrap.me);
  for (const listener of capabilityListeners) listener();
  return bootstrap;
}
