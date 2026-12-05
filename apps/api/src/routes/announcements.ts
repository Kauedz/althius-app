import type { AnnouncementDto } from "@althius/contracts";
import { AnnouncementUpsertInputSchema } from "@althius/contracts";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "../admins.js";
import { asTenant, type RouterContext } from "./context.js";

function toDto(
  row: {
    id: string;
    label: string;
    title: string;
    body: string;
    ctaLabel: string | null;
    ctaUrl: string | null;
    published: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  },
  dismissed?: boolean,
): AnnouncementDto {
  return {
    id: row.id,
    label: row.label,
    title: row.title,
    body: row.body,
    ctaLabel: row.ctaLabel,
    ctaUrl: row.ctaUrl,
    published: row.published,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    ...(dismissed !== undefined ? { dismissed } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function announcementsRoutes(ctx: RouterContext) {
  const announcementsAuthed = ctx.os.use(async ({ context, next }) => {
    const actor = context.actor;
    if (!actor) throw new ORPCError("UNAUTHORIZED");
    // Signed-out callers learn nothing about which features this deployment runs.
    if (!ctx.deps.env?.announcementsEnabled) throw new ORPCError("NOT_FOUND");
    return asTenant(actor, () => next({ context: { ...context, actor } }));
  });

  const requireAdmin = async (userId: string) => {
    const allowed = await isAdmin(ctx.deps as Parameters<typeof isAdmin>[0], userId);
    if (!allowed) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
  };

  return {
    announcements: {
      list: announcementsAuthed.announcements.list.handler(async ({ context, input }) => {
        const now = new Date();
        const [items, dismissals] = await Promise.all([
          ctx.deps.prisma.announcement.findMany({
            where: {
              published: true,
              AND: [
                { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
                { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
              ],
            },
            orderBy: [{ createdAt: "desc" }],
            take: 50,
          }),
          ctx.deps.prisma.announcementDismissal.findMany({
            where: { spaceId: context.actor.spaceId, userId: context.actor.userId },
            select: { announcementId: true },
          }),
        ]);
        const dismissedIds = new Set(dismissals.map((d) => d.announcementId));
        const includeDismissed = input?.includeDismissed ?? false;
        return items
          .map((item) => toDto(item, dismissedIds.has(item.id)))
          .filter((item) => includeDismissed || !item.dismissed);
      }),

      dismiss: announcementsAuthed.announcements.dismiss.handler(async ({ context, input }) => {
        const exists = await ctx.deps.prisma.announcement.findUnique({
          where: { id: input.id },
          select: { id: true, published: true },
        });
        if (!exists?.published) throw new ORPCError("NOT_FOUND");
        await ctx.deps.prisma.announcementDismissal.upsert({
          where: {
            spaceId_userId_announcementId: {
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              announcementId: input.id,
            },
          },
          update: { dismissedAt: new Date() },
          create: {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            announcementId: input.id,
          },
        });
        return { ok: true as const };
      }),

      restore: announcementsAuthed.announcements.restore.handler(async ({ context, input }) => {
        await ctx.deps.prisma.announcementDismissal.deleteMany({
          where: {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            announcementId: input.id,
          },
        });
        return { ok: true as const };
      }),

      admin: {
        list: announcementsAuthed.announcements.admin.list.handler(async ({ context }) => {
          await requireAdmin(context.actor.userId);
          const rows = await ctx.deps.prisma.announcement.findMany({
            orderBy: [{ updatedAt: "desc" }],
            take: 100,
          });
          return rows.map((row) => toDto(row));
        }),

        upsert: announcementsAuthed.announcements.admin.upsert.handler(
          async ({ context, input }) => {
            await requireAdmin(context.actor.userId);
            const parsed = AnnouncementUpsertInputSchema.parse(input);
            const row = await ctx.deps.prisma.announcement.upsert({
              where: { id: parsed.id },
              update: {
                label: parsed.label,
                title: parsed.title,
                body: parsed.body,
                ctaLabel: parsed.ctaLabel ?? null,
                ctaUrl: parsed.ctaUrl ?? null,
                published: parsed.published,
                startsAt: parsed.startsAt ? new Date(parsed.startsAt) : null,
                endsAt: parsed.endsAt ? new Date(parsed.endsAt) : null,
              },
              create: {
                id: parsed.id,
                label: parsed.label,
                title: parsed.title,
                body: parsed.body,
                ctaLabel: parsed.ctaLabel ?? null,
                ctaUrl: parsed.ctaUrl ?? null,
                published: parsed.published,
                startsAt: parsed.startsAt ? new Date(parsed.startsAt) : null,
                endsAt: parsed.endsAt ? new Date(parsed.endsAt) : null,
                createdById: context.actor.userId,
              },
            });
            return toDto(row);
          },
        ),

        remove: announcementsAuthed.announcements.admin.remove.handler(
          async ({ context, input }) => {
            await requireAdmin(context.actor.userId);
            await ctx.deps.prisma.announcement.delete({ where: { id: input.id } });
            return { ok: true as const };
          },
        ),
      },
    },
  };
}
