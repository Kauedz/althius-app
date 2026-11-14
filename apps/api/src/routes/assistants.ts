import { rememberAssistantSpace } from "@althius/auth";
import { ORPCError } from "@orpc/server";
import { revokeAssistant } from "../assistant-access.js";
import type { RouterContext } from "./context.js";

const ASSISTANT_NAME_FALLBACK = "Assistant";

export function assistantsRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const { prisma } = deps;
  return {
    assistants: {
      info: authed.assistants.info.handler(() => ({
        enabled: Boolean(deps.env.assistantServerUrl),
        serverUrl: deps.env.assistantServerUrl ?? "",
      })),
      list: authed.assistants.list.handler(async ({ context }) => {
        const { userId, spaceId } = context.actor;
        const consents = await prisma.oauthConsent.findMany({
          where: { userId, referenceId: spaceId },
          select: { clientId: true, createdAt: true, client: { select: { name: true } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        const used = await prisma.oauthAccessToken.groupBy({
          by: ["clientId"],
          where: {
            userId,
            referenceId: spaceId,
            clientId: { in: consents.map((consent) => consent.clientId) },
          },
          _max: { createdAt: true },
        });
        const lastUsed = new Map(used.map((row) => [row.clientId, row._max.createdAt]));
        return consents.map((consent) => ({
          clientId: consent.clientId,
          name: consent.client.name?.trim() || ASSISTANT_NAME_FALLBACK,
          connectedAt: consent.createdAt.toISOString(),
          lastUsedAt: lastUsed.get(consent.clientId)?.toISOString() ?? null,
        }));
      }),
      revoke: authed.assistants.revoke.handler(async ({ context, input }) => {
        await revokeAssistant(prisma, context.actor, input.clientId);
        return { ok: true as const };
      }),
      client: authed.assistants.client.handler(async ({ input }) => {
        const client = await prisma.oauthClient.findUnique({
          where: { clientId: input.clientId },
          select: { name: true, redirectUris: true },
        });
        if (!client) throw new ORPCError("NOT_FOUND");
        const first = client.redirectUris[0];
        let redirectHost: string | null = null;
        try {
          redirectHost = first ? new URL(first).host : null;
        } catch {
          redirectHost = null;
        }
        return { name: client.name?.trim() || ASSISTANT_NAME_FALLBACK, redirectHost };
      }),
      chooseSpace: authed.assistants.chooseSpace.handler(async ({ context, input }) => {
        const chosen = await rememberAssistantSpace(prisma, context.actor.userId, input.spaceId);
        if (!chosen) throw new ORPCError("NOT_FOUND");
        return { ok: true as const };
      }),
    },
  };
}
