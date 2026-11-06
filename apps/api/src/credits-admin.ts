import { randomUUID } from "node:crypto";
import {
  grantPlatformCredits,
  listPlatformCredits,
  setPlatformMonthlyAllowance,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "./admins.js";
import type { RouterDeps } from "./router.js";

type Deps = Pick<RouterDeps, "prisma" | "env">;

/** The most organizations the operator's credit list shows at once. */
export const MAX_ORGANIZATIONS = 200;

async function requireAdmin(deps: Deps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

async function requireOrganization(deps: Deps, organizationId: string): Promise<void> {
  const organization = await deps.prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!organization) throw new ORPCError("BAD_REQUEST", { message: "Organization not found." });
}

/**
 * Organizations with their credit balances, for the operator who bills them. Only names and numbers: nothing of an
 * organization's chats, files or accounts is read. Past the limit the list says it is cut short.
 */
export async function listCreditsAsAdmin(deps: Deps, userId: string, now: Date) {
  await requireAdmin(deps, userId);
  const found = await deps.prisma.organization.findMany({
    select: {
      id: true,
      name: true,
      // Who to bill: the owner's name and e-mail, nothing from the workspace itself.
      members: {
        where: { role: "owner" },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { user: { select: { name: true, email: true } } },
      },
    },
    orderBy: { name: "asc" },
    take: MAX_ORGANIZATIONS + 1,
  });
  const organizations = found.slice(0, MAX_ORGANIZATIONS);
  const credits = await listPlatformCredits(
    deps.prisma,
    organizations.map((organization) => organization.id),
    now,
  );
  return {
    truncated: found.length > MAX_ORGANIZATIONS,
    organizations: organizations.map((organization) => {
      const row = credits.get(organization.id)!;
      return {
        organizationId: organization.id,
        name: organization.name,
        owner: organization.members[0]?.user ?? null,
        monthlyAllowance: row.monthlyAllowance,
        monthlyRemaining: row.balance.monthlyRemaining,
        topup: row.balance.topup,
        total: row.balance.total,
      };
    }),
  };
}

/** Adds top-up credits, which do not expire. Each call is its own entry, with the admin who made it. */
export async function grantCreditsAsAdmin(
  deps: Deps,
  userId: string,
  input: { organizationId: string; credits: number },
  now: Date,
): Promise<void> {
  await requireAdmin(deps, userId);
  await requireOrganization(deps, input.organizationId);
  await grantPlatformCredits(
    deps.prisma,
    { ...input, source: `admin:${randomUUID()}`, userId },
    now,
  );
}

/** Sets an organization's own monthly allowance, or clears it so the product's default applies again. */
export async function setAllowanceAsAdmin(
  deps: Deps,
  userId: string,
  input: { organizationId: string; monthlyAllowance: number | null },
  now = new Date(),
): Promise<void> {
  await requireAdmin(deps, userId);
  await requireOrganization(deps, input.organizationId);
  await setPlatformMonthlyAllowance(deps.prisma, { ...input, userId }, now);
}
