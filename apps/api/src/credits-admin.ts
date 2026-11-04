import { randomUUID } from "node:crypto";
import { getPlatformCredits, grantPlatformCredits } from "@althius/db";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "./admins.js";
import type { RouterDeps } from "./router.js";

type Deps = Pick<RouterDeps, "prisma" | "env">;

/** The most organizations the operator's credit list shows at once. */
const MAX_ORGANIZATIONS = 200;

async function requireAdmin(deps: Deps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

/**
 * Every organization with its credit balance, for the operator who bills them. Only names and numbers: nothing
 * of an organization's chats, files or accounts is read.
 */
export async function listCreditsAsAdmin(deps: Deps, userId: string, now: Date) {
  await requireAdmin(deps, userId);
  const organizations = await deps.prisma.organization.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: MAX_ORGANIZATIONS,
  });
  return Promise.all(
    organizations.map(async (organization) => {
      const credits = await getPlatformCredits(deps.prisma, organization.id, now);
      return {
        organizationId: organization.id,
        name: organization.name,
        monthlyAllowance: credits.monthlyAllowance,
        monthlyRemaining: credits.balance.monthlyRemaining,
        topup: credits.balance.topup,
        total: credits.balance.total,
      };
    }),
  );
}

/** Adds top-up credits, which do not expire. Each call is its own entry, so two grants of the same size both count. */
export async function grantCreditsAsAdmin(
  deps: Deps,
  userId: string,
  input: { organizationId: string; credits: number },
  now: Date,
): Promise<void> {
  await requireAdmin(deps, userId);
  const organization = await deps.prisma.organization.findUnique({
    where: { id: input.organizationId },
    select: { id: true },
  });
  if (!organization) throw new ORPCError("BAD_REQUEST", { message: "Organization not found." });
  await grantPlatformCredits(deps.prisma, { ...input, source: `admin:${randomUUID()}` }, now);
}

/** Sets an organization's own monthly allowance, or clears it so the product's default applies again. */
export async function setAllowanceAsAdmin(
  deps: Deps,
  userId: string,
  input: { organizationId: string; monthlyAllowance: number | null },
): Promise<void> {
  await requireAdmin(deps, userId);
  await deps.prisma.platformCreditAccount.upsert({
    where: { organizationId: input.organizationId },
    create: { organizationId: input.organizationId, monthlyAllowance: input.monthlyAllowance },
    update: { monthlyAllowance: input.monthlyAllowance },
  });
}
