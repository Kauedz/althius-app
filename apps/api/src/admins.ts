import type { RouterDeps } from "./router.js";

/** Accounts listed in ALTHIUS_ADMIN_EMAILS, once their email is verified. */
export async function isAdmin(
  deps: Pick<RouterDeps, "prisma" | "env">,
  userId: string,
): Promise<boolean> {
  const admins = deps.env.adminEmails ?? [];
  if (admins.length === 0) return false;
  const user = await deps.prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true },
  });
  return Boolean(user?.emailVerified && admins.includes(user.email.toLowerCase()));
}

/**
 * Who may connect the workspace's own services (its Telegram bot, its enrichment keys): the Dono or an admin of that
 * space, or a deployment admin. A space with no member row is a personal one, owned by the person in it.
 */
export async function canManageSpaceConnections(
  deps: Pick<RouterDeps, "prisma" | "env">,
  actor: { userId: string; spaceId: string },
): Promise<boolean> {
  if (await isAdmin(deps, actor.userId)) return true;
  const finder = deps.prisma.spaceMember?.findFirst;
  if (typeof finder !== "function") return false;
  const member = await deps.prisma.spaceMember.findFirst({
    where: { spaceId: actor.spaceId, userId: actor.userId },
    select: { role: true },
  });
  const roles = (member?.role ?? "owner").split(",").map((role) => role.trim());
  return roles.includes("owner") || roles.includes("admin");
}
