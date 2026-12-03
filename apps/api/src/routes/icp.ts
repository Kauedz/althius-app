import { canEditSpaceMemoryPath, ICP_GRIFO_PATH } from "@althius/contracts";
import {
  activateIcpProfile,
  getIcpProfile,
  IcpValidationError,
  listIcpProfiles,
  listSignalDefinitions,
  upsertIcpProfile,
  upsertSignalDefinition,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

async function assertIcpEditPermission(
  prisma: RouterContext["deps"]["prisma"],
  actor: { spaceId: string; userId: string },
): Promise<void> {
  if (!prisma.spaceMember?.findFirst) return;
  const member = await prisma.spaceMember.findFirst({
    where: { spaceId: actor.spaceId, userId: actor.userId },
    select: { role: true },
  });
  const rawRole = member?.role ?? "owner";
  const roles = rawRole.split(",").map((r) => r.trim());
  const role: "owner" | "admin" | "member" | "viewer" = roles.includes("owner")
    ? "owner"
    : roles.includes("admin")
      ? "admin"
      : roles.includes("member")
        ? "member"
        : roles.includes("viewer")
          ? "viewer"
          : "member";
  if (!canEditSpaceMemoryPath(ICP_GRIFO_PATH, role)) {
    throw new ORPCError("FORBIDDEN", {
      message: "Leitores podem ver o ICP, mas não editar.",
    });
  }
}

function mapDomainError(error: unknown): never {
  if (error instanceof IcpValidationError) {
    throw new ORPCError("BAD_REQUEST", { message: error.message });
  }
  throw error;
}

export function icpRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  return {
    icp: {
      get: authed.icp.get.handler(({ context, input }) =>
        getIcpProfile(deps.prisma, context.actor.spaceId, input ?? undefined),
      ),
      list: authed.icp.list.handler(({ context, input }) =>
        listIcpProfiles(deps.prisma, context.actor.spaceId, input ?? undefined),
      ),
      upsert: authed.icp.upsert.handler(async ({ context, input }) => {
        await assertIcpEditPermission(deps.prisma, context.actor);
        try {
          return await upsertIcpProfile(deps.prisma, context.actor.spaceId, input);
        } catch (error) {
          mapDomainError(error);
        }
      }),
      activate: authed.icp.activate.handler(async ({ context, input }) => {
        await assertIcpEditPermission(deps.prisma, context.actor);
        try {
          return await activateIcpProfile(deps.prisma, context.actor.spaceId, input.id);
        } catch (error) {
          mapDomainError(error);
        }
      }),
    },
  };
}

export function signalDefinitionHandlers(ctx: RouterContext) {
  const { authed, deps } = ctx;
  return {
    list: authed.signals.definitions.list.handler(({ context, input }) =>
      listSignalDefinitions(deps.prisma, context.actor.spaceId, input ?? undefined),
    ),
    upsert: authed.signals.definitions.upsert.handler(async ({ context, input }) => {
      await assertIcpEditPermission(deps.prisma, context.actor);
      try {
        return await upsertSignalDefinition(deps.prisma, context.actor.spaceId, input);
      } catch (error) {
        mapDomainError(error);
      }
    }),
  };
}
