// Copiado do OpenBot (SHA 526becc):
// - packages/contracts/src/ipc-team-host.ts (ServerNotificationLevel, SERVER_NOTIFICATION_LEVELS)
// - packages/ui/src/features/servers/ServerActionItems.tsx (SERVER_MUTE_CHOICES)
// - packages/team-client/src/agent-notifications.ts (agentNotificationLevel)
// - src/main/desktop-notifications.ts (desktopAgentEventLevel -> notificationLevelForEvent)
// No Althius o "servidor" do OpenBot é o espaço de trabalho e o "agente" é o bot.
import * as z from "zod";
import { BotAvatarSetSchema } from "./bot-avatar.js";
import { Id } from "./ids.js";

export type NotificationLevel = "all" | "needs-me" | "nothing";
export const NOTIFICATION_LEVELS: readonly NotificationLevel[] = ["all", "needs-me", "nothing"];
export const NotificationLevelSchema = z.enum(["all", "needs-me", "nothing"]);

export type NotificationMuteChoice = "15m" | "1h" | "3h" | "8h" | "24h" | "untilTurnedOn";
export const NOTIFICATION_MUTE_CHOICES: readonly {
  id: NotificationMuteChoice;
  durationMs?: number;
}[] = [
  { id: "15m", durationMs: 15 * 60_000 },
  { id: "1h", durationMs: 60 * 60_000 },
  { id: "3h", durationMs: 3 * 60 * 60_000 },
  { id: "8h", durationMs: 8 * 60 * 60_000 },
  { id: "24h", durationMs: 24 * 60 * 60_000 },
  { id: "untilTurnedOn" },
];
export const NOTIFICATION_MUTE_MAX_MS = 24 * 60 * 60_000;

/** The person's notifications in one space: a level, and a mute that may end at a time. */
export interface SpaceNotificationState {
  level: NotificationLevel;
  muted: boolean;
  /** ISO time the mute ends; null while muted means until turned back on. */
  mutedUntil: string | null;
}

export const DEFAULT_SPACE_NOTIFICATION_STATE: SpaceNotificationState = {
  level: "all",
  muted: false,
  mutedUntil: null,
};

export function agentNotificationLevel(
  serverLevel: NotificationLevel,
  agentLevels: ReadonlyMap<string, NotificationLevel> | null,
  agentId: string | null,
): NotificationLevel {
  if (serverLevel === "nothing" || agentId === null) return serverLevel;
  const own = agentLevels?.get(agentId);
  if (own !== undefined) return own;
  return serverLevel;
}

export function notificationsMuted(state: SpaceNotificationState, now = Date.now()): boolean {
  if (!state.muted) return false;
  return state.mutedUntil === null || Date.parse(state.mutedUntil) > now;
}

/** The level an event is shown at, or null when it stays quiet (OpenBot desktopAgentEventLevel). */
export function notificationLevelForEvent(
  state: SpaceNotificationState,
  agentLevels: ReadonlyMap<string, NotificationLevel> | null,
  agentId: string | null,
  needsUser: boolean,
  now = Date.now(),
): NotificationLevel | null {
  if (notificationsMuted(state, now) || state.level === "nothing") return null;
  const level = agentNotificationLevel(state.level, agentLevels, agentId);
  return level === "all" || (level === "needs-me" && needsUser) ? level : null;
}

export const NotificationSettingsSchema = z.object({
  level: NotificationLevelSchema,
  muted: z.boolean(),
  mutedUntil: z.string().nullable(),
  bots: z.array(
    z.object({
      id: Id,
      name: z.string(),
      color: z.string(),
      avatarSet: BotAvatarSetSchema.optional(),
      level: NotificationLevelSchema.nullable(),
    }),
  ),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

export const SetNotificationLevelInput = z.object({ level: NotificationLevelSchema });
export const SetBotNotificationLevelInput = z.object({
  botId: Id,
  /** null goes back to the space's level. */
  level: NotificationLevelSchema.nullable(),
});
export const MuteNotificationsInput = z.object({
  /** null mutes until turned back on. */
  durationMs: z.number().int().positive().max(NOTIFICATION_MUTE_MAX_MS).nullable(),
});
