import { metaAdLibraryIndexStatus } from "@althius/db";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "./admins.js";
import type { RouterDeps } from "./router.js";

type Deps = Pick<RouterDeps, "prisma" | "env">;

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
  _segment = "contabilidade",
): Promise<never> {
  await requireAdmin(deps, userId);
  throw new ORPCError("PRECONDITION_FAILED", {
    message:
      "Meta Ad Library indexing is disabled until the official Meta token is configured (Apify is not used for Meta).",
  });
}
