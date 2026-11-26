import type { PrismaClient } from "@althius/db";
import { metaAdLibraryIndexStatus, requestMetaAdLibraryIndex } from "@althius/db";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "./admins.js";

type Deps = { prisma: PrismaClient };

async function requireAdmin(deps: Deps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

export async function getMetaAdLibraryIndexStatusAsAdmin(deps: Deps, userId: string) {
  await requireAdmin(deps, userId);
  return metaAdLibraryIndexStatus(deps.prisma);
}

export async function requestMetaAdLibraryIndexAsAdmin(
  deps: Deps,
  userId: string,
  segment = "contabilidade",
) {
  await requireAdmin(deps, userId);
  return requestMetaAdLibraryIndex(deps.prisma, { segment, triggeredBy: "manual" });
}
