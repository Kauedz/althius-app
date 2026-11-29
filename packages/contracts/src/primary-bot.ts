/** The main orchestrator bot every workspace starts with. It is the default for any new conversation. */
export const PRIMARY_BOT_NAME = "Orbe";

/** Former default names kept for recognizing legacy primary bots created before standardization. */
export const LEGACY_PRIMARY_BOT_NAMES = ["Orb", "Chief"] as const;

/** Names reserved exclusively for the workspace's single primary orchestrator bot. */
const RESERVED_PRIMARY_BOT_NAMES = new Set(["orbe", "orb"]);

/** What marks the bot a workspace's onboarding created, so it is found and protected by more than its name. */
export const PRIMARY_BOT_SPAWN_KEY = "onboarding:first";

/** Whether this is the workspace's main orchestrator bot, which cannot be archived, deleted, or duplicated. */
export function isPrimaryBot(bot: { spawnKey?: string | null }): boolean {
  return bot.spawnKey === PRIMARY_BOT_SPAWN_KEY;
}

/** Whether a bot name matches the primary orchestrator name (including legacy Orb/Chief names). */
export function isPrimaryBotName(name: string | null | undefined): boolean {
  const normalized = (name ?? "").trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === PRIMARY_BOT_NAME.toLowerCase()) return true;
  return LEGACY_PRIMARY_BOT_NAMES.some((legacy) => legacy.toLowerCase() === normalized);
}

/** Whether a bot name is reserved for the workspace's primary orchestrator (Orbe/Orb). */
export function isReservedPrimaryBotName(name: string | null | undefined): boolean {
  const normalized = (name ?? "").trim().toLowerCase();
  return normalized.length > 0 && RESERVED_PRIMARY_BOT_NAMES.has(normalized);
}

/**
 * The tool switches a bot runs with. The Orbe's tools are always on and it always manages its bots, whatever was
 * stored for it before, so nobody can switch one off and nothing about them is shown.
 */
export function botToolSwitches(bot: {
  spawnKey?: string | null;
  disabledBuiltinTools?: readonly string[] | null;
  fleetManagement?: boolean | null;
}): { disabledBuiltinTools: string[]; fleetManagement: boolean } {
  if (isPrimaryBot(bot)) return { disabledBuiltinTools: [], fleetManagement: true };
  return {
    disabledBuiltinTools: [...(bot.disabledBuiltinTools ?? [])],
    fleetManagement: bot.fleetManagement ?? false,
  };
}
