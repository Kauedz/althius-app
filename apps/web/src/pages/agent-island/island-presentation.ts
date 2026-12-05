// Copiado do OpenBot: packages/team-client/src/dynamic-island-presentation.ts
// -> apps/web/src/pages/agent-island/island-presentation.ts
import type { Bot } from "@althius/contracts";
import { isRunWaitingOnUser, isRunWorking } from "@althius/core";

/** At most this many working bots share the island; the rest are in the app. */
const ISLAND_WORKING_LIMIT = 3;

export type IslandPresentation =
  | { mode: "idle" }
  | { mode: "needsYou"; bot: Bot; more: number }
  | { mode: "failed"; bot: Bot }
  | { mode: "working"; bots: Bot[] }
  | { mode: "message"; bot: Bot; key: string };

/** A message dismissed from the island stays dismissed until the bot says something new. */
export function islandMessageKey(bot: Bot): string {
  return `${bot.id}:${bot.updatedAt}`;
}

/**
 * What the island shows, most urgent first, as OpenBot orders it: a bot waiting on the person
 * (a question, an approval, a takeover), then an unseen failure, then work in progress, then
 * the newest unread reply. Nothing to show means idle, and the island hides.
 */
export function islandPresentation(
  bots: readonly Bot[],
  dismissed: ReadonlySet<string> = new Set(),
): IslandPresentation {
  const live = bots.filter((bot) => bot.archivedAt === null);
  const waiting = live.filter((bot) => isRunWaitingOnUser(bot.status));
  const first = waiting[0];
  if (first) return { mode: "needsYou", bot: first, more: waiting.length - 1 };
  const failed = live.find((bot) => bot.status === "failed" && bot.unread);
  if (failed) return { mode: "failed", bot: failed };
  const working = live.filter((bot) => isRunWorking(bot.status));
  if (working.length > 0) return { mode: "working", bots: working.slice(0, ISLAND_WORKING_LIMIT) };
  const message = live
    .filter(
      (bot) => bot.unread && bot.preview.trim() !== "" && !dismissed.has(islandMessageKey(bot)),
    )
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))[0];
  if (message) return { mode: "message", bot: message, key: islandMessageKey(message) };
  return { mode: "idle" };
}
