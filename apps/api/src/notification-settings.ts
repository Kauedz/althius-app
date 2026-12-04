// OpenBot: src/main/agent-notification-level-store.ts + src/main/team-api/route-agent-notification-levels.ts
// (nível do servidor, nível por agente, silenciar com duração). Effect -> async/await sobre o Prisma; o
// "servidor" é o espaço e o "agente" é o bot da pessoa. Os níveis valem para as notificações do navegador.
import type { Actor, NotificationLevel, NotificationSettings } from "@althius/contracts";
import { NOTIFICATION_MUTE_MAX_MS } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { ORPCError } from "@orpc/server";

type Prisma = Pick<PrismaClient, "notificationPreference" | "bot">;
type Scope = Pick<Actor, "spaceId" | "userId">;

function level(value: string | null | undefined): NotificationLevel | null {
  return value === "all" || value === "needs-me" || value === "nothing" ? value : null;
}

export async function loadNotificationSettings(
  prisma: Prisma,
  actor: Scope,
  now = new Date(),
): Promise<NotificationSettings> {
  const [preference, bots] = await Promise.all([
    prisma.notificationPreference.findUnique({
      where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
      select: { level: true, muted: true, mutedUntil: true },
    }),
    prisma.bot.findMany({
      where: { spaceId: actor.spaceId, userId: actor.userId, archivedAt: null },
      select: { id: true, name: true, color: true, avatarSet: true, notificationLevel: true },
      orderBy: [{ pinned: "desc" }, { position: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  // A timed mute that already ended reads as not muted (OpenBot clears it when the timer fires).
  const ended = Boolean(preference?.muted && preference.mutedUntil && preference.mutedUntil <= now);
  return {
    level: level(preference?.level) ?? "all",
    muted: Boolean(preference?.muted) && !ended,
    mutedUntil: preference?.muted && !ended ? (preference.mutedUntil?.toISOString() ?? null) : null,
    bots: bots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      color: bot.color,
      avatarSet: bot.avatarSet === "althius" ? "althius" : "organic",
      level: level(bot.notificationLevel),
    })),
  };
}

async function savePreference(
  prisma: Prisma,
  actor: Scope,
  data: { level?: NotificationLevel; muted?: boolean; mutedUntil?: Date | null },
) {
  await prisma.notificationPreference.upsert({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    create: { spaceId: actor.spaceId, userId: actor.userId, ...data },
    update: data,
  });
}

export async function setSpaceNotificationLevel(
  prisma: Prisma,
  actor: Scope,
  next: NotificationLevel,
): Promise<NotificationSettings> {
  await savePreference(prisma, actor, { level: next });
  return loadNotificationSettings(prisma, actor);
}

export async function setBotNotificationLevel(
  prisma: Prisma,
  actor: Scope,
  botId: string,
  next: NotificationLevel | null,
): Promise<NotificationSettings> {
  const { count } = await prisma.bot.updateMany({
    where: { id: botId, spaceId: actor.spaceId, userId: actor.userId },
    data: { notificationLevel: next },
  });
  if (count === 0) throw new ORPCError("NOT_FOUND", { message: "Bot not found" });
  return loadNotificationSettings(prisma, actor);
}

export async function muteNotifications(
  prisma: Prisma,
  actor: Scope,
  durationMs: number | null,
  now = new Date(),
): Promise<NotificationSettings> {
  const until =
    durationMs === null
      ? null
      : new Date(now.getTime() + Math.min(durationMs, NOTIFICATION_MUTE_MAX_MS));
  await savePreference(prisma, actor, { muted: true, mutedUntil: until });
  return loadNotificationSettings(prisma, actor, now);
}

export async function unmuteNotifications(
  prisma: Prisma,
  actor: Scope,
): Promise<NotificationSettings> {
  await savePreference(prisma, actor, { muted: false, mutedUntil: null });
  return loadNotificationSettings(prisma, actor);
}
