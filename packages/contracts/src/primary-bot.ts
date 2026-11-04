/** The main bot every workspace starts with: the astronaut. It is the default for any new conversation. */
export const PRIMARY_BOT_NAME = "Orb";

/** What marks the bot a workspace's onboarding created, so it is found and protected by more than its name. */
export const PRIMARY_BOT_SPAWN_KEY = "onboarding:first";

/** Whether this is the workspace's main bot, which cannot be archived or deleted. */
export function isPrimaryBot(bot: { spawnKey?: string | null }): boolean {
  return bot.spawnKey === PRIMARY_BOT_SPAWN_KEY;
}
