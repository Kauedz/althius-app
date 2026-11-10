import type { PrismaClient } from "@althius/db";

export type OrganizationDeletionFailure =
  | "not_found"
  | "name_mismatch"
  | "own_organization"
  | "shared_members"
  | "content_without_members";

/** Why an operator could not delete a workspace. The message is ours and safe to show the operator. */
export class OrganizationDeletionError extends Error {
  readonly failure: OrganizationDeletionFailure;
  constructor(failure: OrganizationDeletionFailure, message: string) {
    super(message);
    this.name = "OrganizationDeletionError";
    this.failure = failure;
  }
}

/**
 * Deletes a workspace the operator no longer wants, with the accounts that exist only in it. Each account goes
 * through the same deletion a person gets when they delete their own account (their bots, computers and files are torn
 * down first), and the workspace goes with the last one. It refuses when it would take an account that also belongs to
 * another workspace, when the operator is in it, and when the name typed is not the workspace's own. A failure part-way
 * leaves what is left to delete again: the accounts already gone are not asked for twice.
 */
export async function deleteOrganizationWithAccounts(
  deps: {
    prisma: Pick<PrismaClient, "organization" | "member" | "bot" | "computer">;
    /** Deletes one account with everything that leaves with it. */
    deleteAccount: (userId: string) => Promise<void>;
  },
  input: { organizationId: string; name: string; operatorUserId: string },
): Promise<{ deletedAccounts: number }> {
  const organization = await deps.prisma.organization.findUnique({
    where: { id: input.organizationId },
    select: {
      id: true,
      name: true,
      members: { select: { userId: true, user: { select: { email: true } } } },
    },
  });
  if (!organization) throw new OrganizationDeletionError("not_found", "Workspace not found.");
  if (input.name.trim().toLowerCase() !== organization.name.trim().toLowerCase()) {
    throw new OrganizationDeletionError("name_mismatch", "The name typed is not this workspace's.");
  }
  if (organization.members.some((member) => member.userId === input.operatorUserId)) {
    throw new OrganizationDeletionError(
      "own_organization",
      "You are a member of this workspace, so it cannot be deleted from here.",
    );
  }
  const shared: string[] = [];
  for (const member of organization.members) {
    const elsewhere = await deps.prisma.member.count({
      where: { userId: member.userId, organizationId: { not: organization.id } },
    });
    if (elsewhere > 0) shared.push(member.user.email);
  }
  if (shared.length > 0) {
    throw new OrganizationDeletionError(
      "shared_members",
      `These accounts also belong to another workspace, so they stay: ${shared.join(", ")}. Remove them from this workspace first.`,
    );
  }
  if (organization.members.length === 0) {
    const [bots, computers] = await Promise.all([
      deps.prisma.bot.count({ where: { space: { organizationId: organization.id } } }),
      deps.prisma.computer.count({ where: { space: { organizationId: organization.id } } }),
    ]);
    if (bots + computers > 0) {
      throw new OrganizationDeletionError(
        "content_without_members",
        "This workspace has bots or computers but no member to delete them with.",
      );
    }
  }
  let deletedAccounts = 0;
  for (const member of organization.members) {
    await deps.deleteAccount(member.userId);
    deletedAccounts += 1;
  }
  await deps.prisma.organization.deleteMany({ where: { id: organization.id } });
  return { deletedAccounts };
}
