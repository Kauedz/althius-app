import { randomBytes } from "node:crypto";
import { effectiveMemberCreditLimit } from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { removePersonFromSpaceGroups } from "./groups.js";

export type ManageableSpaceRole = "owner" | "admin" | "member" | "viewer";

function firstRole(role: string): ManageableSpaceRole {
  const roles = rolesOf(role);
  for (const r of ["owner", "admin", "member", "viewer"] as const) if (roles.includes(r)) return r;
  return "member";
}

function startOfMonth(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Net Althius credits a member spent this month in this space (spends minus refunds tied to them). */
export async function memberCreditsUsedThisMonth(
  prisma: Pick<PrismaClient, "platformCreditEntry">,
  input: { spaceId: string; userId: string },
): Promise<number> {
  const rows = await prisma.platformCreditEntry.groupBy({
    by: ["kind"],
    where: {
      spaceId: input.spaceId,
      userId: input.userId,
      kind: { in: ["spend", "refund"] },
      createdAt: { gte: startOfMonth() },
    },
    _sum: { credits: true },
  });
  const net = rows.reduce((sum, row) => sum + (row._sum.credits ?? 0), 0);
  return Math.max(0, -net);
}

/** Where a member stands against their monthly cap, for a spend about to happen. */
export async function memberCreditAllowance(
  prisma: Pick<PrismaClient, "spaceMember" | "platformCreditEntry">,
  input: { spaceId: string; userId: string },
): Promise<{
  limit: number | null;
  used: number;
  remaining: number | null;
  role: ManageableSpaceRole;
}> {
  const member = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    select: { role: true, creditLimit: true },
  });
  const role = member ? firstRole(member.role) : "member";
  const limit = member ? effectiveMemberCreditLimit(member.role, member.creditLimit) : null;
  const used = limit == null ? 0 : await memberCreditsUsedThisMonth(prisma, input);
  return { limit, used, remaining: limit == null ? null : Math.max(0, limit - used), role };
}

export async function setSpaceMemberCreditLimit(
  prisma: PrismaClient,
  input: { spaceId: string; actorUserId: string; userId: string; creditLimit: number | null },
): Promise<void> {
  const manager = await requireSpaceManager(prisma, {
    spaceId: input.spaceId,
    userId: input.actorUserId,
  });
  if (!manager.isOwner) {
    throw new SpaceMembersError("Só o Dono define o limite de crédito dos membros.", "forbidden");
  }
  const updated = await prisma.spaceMember.updateMany({
    where: { spaceId: input.spaceId, userId: input.userId },
    data: { creditLimit: input.creditLimit },
  });
  if (updated.count === 0) throw new SpaceMembersError("Member not found.", "not_found");
}

function newId(): string {
  return randomBytes(16).toString("hex");
}

export function rolesOf(role: string): string[] {
  return role
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function hasManageRole(role: string): boolean {
  const roles = rolesOf(role);
  return roles.includes("owner") || roles.includes("admin");
}

export function isOwnerRole(role: string): boolean {
  return rolesOf(role).includes("owner");
}

export async function isSpaceOwner(
  prisma: Pick<PrismaClient, "spaceMember">,
  actor: { spaceId: string; userId: string },
): Promise<boolean> {
  const member = await prisma.spaceMember.findFirst({
    where: { spaceId: actor.spaceId, userId: actor.userId },
    select: { role: true, member: { select: { role: true } } },
  });
  if (!member) return false;
  return isOwnerRole(member.role) || isOwnerRole(member.member.role);
}

export class SpaceMembersError extends Error {
  constructor(
    message: string,
    readonly code: "forbidden" | "not_found" | "conflict" | "seats" | "invalid" | "last_owner",
  ) {
    super(message);
    this.name = "SpaceMembersError";
  }
}

async function _spaceOrganizationId(prisma: PrismaClient, spaceId: string): Promise<string> {
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  if (!space) throw new SpaceMembersError("Space not found.", "not_found");
  return space.organizationId;
}

export async function requireSpaceManager(
  prisma: PrismaClient,
  input: { spaceId: string; userId: string },
): Promise<{ organizationId: string; role: string; organizationRole: string; isOwner: boolean }> {
  const membership = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    select: { role: true, organizationId: true, member: { select: { role: true } } },
  });
  if (!membership) throw new SpaceMembersError("Not a member of this space.", "forbidden");
  const combined = `${membership.role},${membership.member.role}`;
  if (!hasManageRole(combined)) {
    throw new SpaceMembersError("Only owners and admins can manage members.", "forbidden");
  }
  const isOwner = isOwnerRole(membership.role) || isOwnerRole(membership.member.role);
  return {
    organizationId: membership.organizationId,
    role: membership.role,
    organizationRole: membership.member.role,
    isOwner,
  };
}

export async function loadSpaceMembersView(
  prisma: PrismaClient,
  input: { spaceId: string; userId: string },
) {
  const membership = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    select: { role: true, organizationId: true, member: { select: { role: true } } },
  });
  if (!membership) throw new SpaceMembersError("Not a member of this space.", "forbidden");
  const organizationId = membership.organizationId;
  const combined = `${membership.role},${membership.member.role}`;
  const canManage = hasManageRole(combined);
  const yourRole = firstRole(membership.role);

  const [members, invitations, billing] = await Promise.all([
    prisma.spaceMember.findMany({
      where: { spaceId: input.spaceId },
      orderBy: { createdAt: "asc" },
      select: {
        userId: true,
        role: true,
        creditLimit: true,
        createdAt: true,
        member: { select: { user: { select: { email: true, name: true } } } },
      },
    }),
    canManage
      ? prisma.invitation.findMany({
          where: {
            organizationId,
            status: "pending",
            expiresAt: { gt: new Date() },
            OR: [{ spaceId: input.spaceId }, { spaceId: null }],
          },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            spaceId: true,
            email: true,
            role: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    prisma.billingAccount.findUnique({
      where: { organizationId },
      select: { seats: true },
    }),
  ]);

  const used = members.length + invitations.length;
  const monthUse = canManage
    ? await Promise.all(
        members.map((row) =>
          memberCreditsUsedThisMonth(prisma, { spaceId: input.spaceId, userId: row.userId }).catch(
            () => 0,
          ),
        ),
      )
    : members.map(() => 0);
  return {
    members: members.map((row, index) => ({
      userId: row.userId,
      email: row.member.user.email,
      name: row.member.user.name,
      role: firstRole(row.role),
      joinedAt: row.createdAt.toISOString(),
      isYou: row.userId === input.userId,
      creditLimit: row.creditLimit ?? null,
      creditsUsedThisMonth: monthUse[index] ?? 0,
    })),
    invitations: invitations.map((row) => ({
      id: row.id,
      spaceId: row.spaceId ?? undefined,
      email: row.email,
      role: ((row.role && rolesOf(row.role)[0]) || "member") as ManageableSpaceRole,
      status: "pending" as const,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      inviterName: row.user.name,
    })),
    seats: {
      used,
      limit: billing?.seats ?? null,
    },
    canManage,
    yourRole,
  };
}

export async function inviteSpaceMember(
  prisma: PrismaClient,
  input: {
    spaceId: string;
    targetSpaceId?: string;
    inviterUserId: string;
    email: string;
    role: "admin" | "member" | "viewer";
  },
) {
  // The inviter must manage the space the invitation is for, not only the one they are working in.
  const targetSpaceId = input.targetSpaceId ?? input.spaceId;
  const { organizationId } = await requireSpaceManager(prisma, {
    spaceId: targetSpaceId,
    userId: input.inviterUserId,
  });
  const email = input.email.trim().toLowerCase();
  if (!email) throw new SpaceMembersError("Email is required.", "invalid");

  const targetSpace = await prisma.space.findFirst({
    where: { id: targetSpaceId, organizationId, deletingAt: null },
    select: { id: true },
  });
  if (!targetSpace) throw new SpaceMembersError("Space not found.", "not_found");

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existingUser) {
    const already = await prisma.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId: targetSpace.id, userId: existingUser.id } },
      select: { id: true },
    });
    if (already) throw new SpaceMembersError("That person is already a member.", "conflict");
  }

  const view = await loadSpaceMembersView(prisma, {
    spaceId: targetSpace.id,
    userId: input.inviterUserId,
  });
  if (view.seats.limit != null && view.seats.used >= view.seats.limit) {
    throw new SpaceMembersError("No seats left on this plan.", "seats");
  }

  const pending = await prisma.invitation.findFirst({
    where: {
      organizationId,
      email,
      status: "pending",
      expiresAt: { gt: new Date() },
      OR: [{ spaceId: targetSpace.id }, { spaceId: null }],
    },
  });
  if (pending)
    throw new SpaceMembersError("An invitation is already pending for that email.", "conflict");

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const created = await prisma.invitation.create({
    data: {
      id: newId(),
      organizationId,
      spaceId: targetSpace.id,
      email,
      role: input.role,
      status: "pending",
      expiresAt,
      createdAt: new Date(),
      inviterId: input.inviterUserId,
    },
    select: {
      id: true,
      spaceId: true,
      email: true,
      role: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      user: { select: { name: true } },
    },
  });

  return {
    id: created.id,
    spaceId: created.spaceId ?? targetSpace.id,
    email: created.email,
    role: (created.role as "admin" | "member" | "viewer") || "member",
    status: "pending" as const,
    expiresAt: created.expiresAt.toISOString(),
    createdAt: created.createdAt.toISOString(),
    inviterName: created.user.name,
    organizationId,
  };
}

export async function cancelSpaceInvitation(
  prisma: PrismaClient,
  input: { spaceId: string; userId: string; invitationId: string },
) {
  const { organizationId } = await requireSpaceManager(prisma, input);
  const updated = await prisma.invitation.updateMany({
    // Only this space's own invitations, or the organization-wide ones; another space's belong to its managers.
    where: {
      id: input.invitationId,
      organizationId,
      status: "pending",
      OR: [{ spaceId: input.spaceId }, { spaceId: null }],
    },
    data: { status: "canceled" },
  });
  if (updated.count === 0) throw new SpaceMembersError("Invitation not found.", "not_found");
}

export async function setSpaceMemberRole(
  prisma: PrismaClient,
  input: { spaceId: string; actorUserId: string; userId: string; role: ManageableSpaceRole },
) {
  const manager = await requireSpaceManager(prisma, {
    spaceId: input.spaceId,
    userId: input.actorUserId,
  });
  if (input.userId === input.actorUserId && input.role !== "owner") {
    // demoting self checked via last owner below
  }
  const target = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    select: {
      role: true,
      organizationId: true,
      member: { select: { id: true, role: true, user: { select: { email: true, name: true } } } },
      createdAt: true,
    },
  });
  if (!target) throw new SpaceMembersError("Member not found.", "not_found");

  if ((input.role === "owner" || isOwnerRole(target.role)) && !manager.isOwner) {
    throw new SpaceMembersError(
      "Only owners can promote to owner or modify owner roles.",
      "forbidden",
    );
  }

  if (isOwnerRole(target.role) && input.role !== "owner") {
    const ownerCount = await prisma.spaceMember.count({
      where: { spaceId: input.spaceId, OR: [{ role: "owner" }, { role: { contains: "owner" } }] },
    });
    if (ownerCount <= 1) {
      throw new SpaceMembersError("Keep at least one owner.", "last_owner");
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.spaceMember.update({
      where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
      data: { role: input.role },
    });
    // The organization's own role (it decides billing) follows a promotion only when an owner of the organization makes
    // it. Whoever owns a space only, such as a member who just created one, changes that space's role and nothing wider.
    if (isOwnerRole(manager.organizationRole)) {
      if (input.role === "owner") {
        await tx.member.update({
          where: { id: target.member.id },
          data: { role: "owner" },
        });
      } else if (isOwnerRole(target.member.role)) {
        const otherOwnerSpaces = await tx.spaceMember.count({
          where: {
            organizationId: target.organizationId,
            userId: input.userId,
            spaceId: { not: input.spaceId },
            role: "owner",
          },
        });
        if (otherOwnerSpaces === 0) {
          await tx.member.update({
            where: { id: target.member.id },
            data: { role: input.role },
          });
        }
      }
    }
  });

  return {
    userId: input.userId,
    email: target.member.user.email,
    name: target.member.user.name,
    role: input.role,
    joinedAt: target.createdAt.toISOString(),
    isYou: input.userId === input.actorUserId,
  };
}

export async function removeSpaceMember(
  prisma: PrismaClient,
  input: { spaceId: string; actorUserId: string; userId: string },
) {
  const manager = await requireSpaceManager(prisma, {
    spaceId: input.spaceId,
    userId: input.actorUserId,
  });
  if (input.userId === input.actorUserId) {
    throw new SpaceMembersError("You cannot remove yourself.", "invalid");
  }
  const target = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    select: { role: true, organizationId: true, member: { select: { id: true } } },
  });
  if (!target) throw new SpaceMembersError("Member not found.", "not_found");
  if (isOwnerRole(target.role)) {
    if (!manager.isOwner) {
      throw new SpaceMembersError("Only owners can remove an owner.", "forbidden");
    }
    const ownerCount = await prisma.spaceMember.count({
      where: { spaceId: input.spaceId, role: "owner" },
    });
    if (ownerCount <= 1) throw new SpaceMembersError("Keep at least one owner.", "last_owner");
  }

  await prisma.$transaction(async (tx) => {
    // Their place in shared groups goes with their place in the space.
    await removePersonFromSpaceGroups(tx, { spaceId: input.spaceId, userId: input.userId });
    await tx.spaceMember.delete({
      where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    });
    const remaining = await tx.spaceMember.count({
      where: { organizationId: target.organizationId, userId: input.userId },
    });
    if (remaining === 0) {
      await tx.member.delete({ where: { id: target.member.id } });
    }
  });
}

export async function acceptSpaceInvitation(
  prisma: PrismaClient,
  input: { invitationId: string; userId: string; email: string },
) {
  const invitation = await prisma.invitation.findUnique({
    where: { id: input.invitationId },
  });
  if (invitation?.status !== "pending") {
    throw new SpaceMembersError("Invitation not found.", "not_found");
  }
  if (invitation.expiresAt.getTime() < Date.now()) {
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: "expired" },
    });
    throw new SpaceMembersError("This invitation has expired.", "invalid");
  }
  if (invitation.email.trim().toLowerCase() !== input.email.trim().toLowerCase()) {
    throw new SpaceMembersError("Sign in with the invited email to accept.", "forbidden");
  }

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { email: true, emailVerified: true },
  });
  if (
    !user?.emailVerified ||
    user.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()
  ) {
    throw new SpaceMembersError("Sign in with the invited email to accept.", "forbidden");
  }

  const role = (
    invitation.role === "owner"
      ? "owner"
      : invitation.role === "admin"
        ? "admin"
        : invitation.role === "viewer"
          ? "viewer"
          : "member"
  ) as ManageableSpaceRole;
  // A Leitor is a Leitor in the spaces; at the organization level they are an ordinary member.
  const orgRole = role === "viewer" ? "member" : role;
  const keepsAdmin = role === "member" || role === "viewer";

  // An invitation made for one space joins that space only; an older one, made before invitations
  // named a space, joins every space of the organization.
  const spaces = await prisma.space.findMany({
    where: {
      organizationId: invitation.organizationId,
      deletingAt: null,
      ...(invitation.spaceId ? { id: invitation.spaceId } : {}),
    },
    select: { id: true },
  });
  if (spaces.length === 0) {
    throw new SpaceMembersError(
      invitation.spaceId ? "Space not found." : "Organization has no spaces.",
      "not_found",
    );
  }

  await prisma.$transaction(async (tx) => {
    const existingMember = await tx.member.findUnique({
      where: {
        organizationId_userId: {
          organizationId: invitation.organizationId,
          userId: input.userId,
        },
      },
      select: { role: true },
    });
    const finalOrgRole =
      existingMember &&
      (isOwnerRole(existingMember.role) || (existingMember.role === "admin" && keepsAdmin))
        ? existingMember.role
        : orgRole;

    await tx.member.upsert({
      where: {
        organizationId_userId: {
          organizationId: invitation.organizationId,
          userId: input.userId,
        },
      },
      create: {
        id: newId(),
        organizationId: invitation.organizationId,
        userId: input.userId,
        role: finalOrgRole,
        createdAt: new Date(),
      },
      update: { role: finalOrgRole },
    });
    for (const space of spaces) {
      const existingSpaceMember = await tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: space.id, userId: input.userId } },
        select: { role: true },
      });
      const finalSpaceRole =
        existingSpaceMember &&
        (isOwnerRole(existingSpaceMember.role) ||
          (existingSpaceMember.role === "admin" && keepsAdmin))
          ? existingSpaceMember.role
          : role;

      await tx.spaceMember.upsert({
        where: { spaceId_userId: { spaceId: space.id, userId: input.userId } },
        create: {
          id: newId(),
          spaceId: space.id,
          organizationId: invitation.organizationId,
          userId: input.userId,
          role: finalSpaceRole,
          createdAt: new Date(),
        },
        update: { role: finalSpaceRole },
      });
    }
    await tx.invitation.update({
      where: { id: invitation.id },
      data: { status: "accepted" },
    });
  });

  const defaultSpace =
    spaces.find((space) => space.id === invitation.organizationId)?.id ?? spaces[0]!.id;
  return { ok: true as const, spaceId: defaultSpace };
}
