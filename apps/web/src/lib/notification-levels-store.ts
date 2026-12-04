// OpenBot: src/renderer/src/features/settings/notification-levels-store.ts (Solid store) -> um estado de módulo
// lido pelas notificações do navegador; a tela de Notificações e o Shell o mantêm em dia com o servidor.
import type {
  NotificationLevel,
  NotificationSettings,
  ProductEvent,
  SpaceNotificationState,
} from "@althius/contracts";
import { DEFAULT_SPACE_NOTIFICATION_STATE, notificationLevelForEvent } from "@althius/contracts";

let state: SpaceNotificationState = DEFAULT_SPACE_NOTIFICATION_STATE;
let botLevels: ReadonlyMap<string, NotificationLevel> = new Map();

export function setNotificationLevels(settings: NotificationSettings | undefined): void {
  if (!settings) return;
  state = { level: settings.level, muted: settings.muted, mutedUntil: settings.mutedUntil };
  botLevels = new Map(
    settings.bots.flatMap((bot) => (bot.level === null ? [] : [[bot.id, bot.level] as const])),
  );
}

/** Message cards that wait for the person (OpenBot agentEventNeedsUser: prompt, approval, takeover). */
const NEEDS_USER_BLOCKS = new Set([
  "ask",
  "choice",
  "mcp_approval",
  "connect",
  "app_connect",
  "import_setup",
  "call_request",
]);

export function eventNeedsUser(event: Pick<ProductEvent, "type" | "payload">): boolean {
  if (event.type === "run.waiting_input" || event.type === "computer.takeover.requested")
    return true;
  if (event.type !== "thread.message.created") return false;
  const blocks = Array.isArray(event.payload.blocks) ? event.payload.blocks : [];
  return blocks.some(
    (block) =>
      Boolean(block) &&
      typeof block === "object" &&
      "kind" in block &&
      typeof block.kind === "string" &&
      NEEDS_USER_BLOCKS.has(block.kind),
  );
}

/** Whether the space's level, the bot's own level and any mute let this event notify. */
export function notificationLevelsAllow(
  event: Pick<ProductEvent, "type" | "payload">,
  botId: string | null,
  now = Date.now(),
): boolean {
  return notificationLevelForEvent(state, botLevels, botId, eventNeedsUser(event), now) !== null;
}
