import {
  listPublishedPagesForSpace,
  PublishedPageNotFoundError,
  unpublishPageBySlugOrId,
} from "@althius/adapters";
import { ORPCError } from "@orpc/server";
import { asTenant, type RouterContext } from "./context.js";

export function publishedPagesRoutes(ctx: RouterContext) {
  const publishedAppsAuthed = ctx.os.use(async ({ context, next }) => {
    const actor = context.actor;
    if (!actor) throw new ORPCError("UNAUTHORIZED");
    // Signed-out callers learn nothing about which features this deployment runs.
    if (!ctx.deps.env?.publishedAppsEnabled) throw new ORPCError("NOT_FOUND");
    return asTenant(actor, () => next({ context: { ...context, actor } }));
  });

  const apiUrl = ctx.deps.env?.apiUrl ?? "http://127.0.0.1:3100";
  const publishedAppsOrigin = ctx.deps.env?.publishedAppsOrigin;

  return {
    publishedPages: {
      list: publishedAppsAuthed.publishedPages.list.handler(async ({ context, input }) => {
        return listPublishedPagesForSpace(
          { prisma: ctx.deps.prisma, apiUrl, publishedAppsOrigin },
          { spaceId: context.actor.spaceId, botId: input?.botId },
        );
      }),
      unpublish: publishedAppsAuthed.publishedPages.unpublish.handler(
        async ({ context, input }) => {
          try {
            return await unpublishPageBySlugOrId(
              { prisma: ctx.deps.prisma, apiUrl, publishedAppsOrigin },
              { spaceId: context.actor.spaceId, idOrSlug: input.id },
            );
          } catch (error) {
            if (error instanceof PublishedPageNotFoundError) throw new ORPCError("NOT_FOUND");
            throw error;
          }
        },
      ),
    },
  };
}
