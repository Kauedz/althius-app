import {
  createPublishedForm,
  listPublishedFormSubmissions,
  listPublishedForms,
  updatePublishedForm,
} from "@althius/adapters";
import { ORPCError } from "@orpc/server";
import { asTenant, type RouterContext } from "./context.js";

export function publishedFormsRoutes(ctx: RouterContext) {
  const authed = ctx.os.use(async ({ context, next }) => {
    const actor = context.actor;
    if (!actor) throw new ORPCError("UNAUTHORIZED");
    // Signed-out callers learn nothing about which features this deployment runs.
    if (!ctx.deps.env?.publishedAppsEnabled) throw new ORPCError("NOT_FOUND");
    return asTenant(actor, () => next({ context: { ...context, actor } }));
  });
  const apiUrl = ctx.deps.env?.apiUrl ?? "http://127.0.0.1:3100";
  const origin = ctx.deps.env?.publishedAppsOrigin;

  return {
    publishedForms: {
      list: authed.publishedForms.list.handler(async ({ context }) =>
        listPublishedForms(ctx.deps.prisma, context.actor.spaceId, apiUrl, origin),
      ),
      create: authed.publishedForms.create.handler(async ({ context, input }) =>
        createPublishedForm(
          ctx.deps.prisma,
          { ...input, spaceId: context.actor.spaceId, createdById: context.actor.userId },
          apiUrl,
          origin,
        ),
      ),
      update: authed.publishedForms.update.handler(async ({ context, input }) => {
        try {
          return await updatePublishedForm(
            ctx.deps.prisma,
            context.actor.spaceId,
            input,
            apiUrl,
            origin,
          );
        } catch (error) {
          throw new ORPCError("BAD_REQUEST", {
            message: error instanceof Error ? error.message : "Erro ao atualizar formulário.",
          });
        }
      }),
      submissions: authed.publishedForms.submissions.handler(async ({ context, input }) =>
        listPublishedFormSubmissions(ctx.deps.prisma, context.actor.spaceId, input.formId),
      ),
    },
  };
}
