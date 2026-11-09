import { randomBytes } from "node:crypto";
import type { PrismaClient } from "./client.js";

function newId(): string {
  return randomBytes(16).toString("hex");
}

function toSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "org";
}

export interface ProvisionCompanyInput {
  companyName: string;
  adminEmail: string;
  seats?: number | null;
  inviterUserId: string;
}

export interface ProvisionCompanyResult {
  organizationId: string;
  spaceId: string;
  invitationId: string;
}

/**
 * Platform operator provisions a new tenant organization with its first space,
 * an optional billing account seat limit, and a pending 'owner' invitation for the admin.
 *
 * Idempotent: repeating the action for the same company name and admin email does not
 * duplicate the organization or create duplicate invitations.
 */
export async function provisionCompany(
  prisma: PrismaClient,
  input: ProvisionCompanyInput,
): Promise<ProvisionCompanyResult> {
  const companyName = input.companyName.trim();
  const email = input.adminEmail.trim().toLowerCase();
  if (!companyName) {
    throw new Error("Company name is required");
  }
  if (!email) {
    throw new Error("Admin email is required");
  }

  // Check if an organization with this name already exists
  const existingOrgs = await prisma.organization.findMany({
    where: { name: { equals: companyName, mode: "insensitive" } },
    select: { id: true, name: true },
  });

  // Find if any of these existing organizations matches this admin email
  // (has an invitation for this email or user is already a member)
  let orgId: string | null = null;
  let spaceId: string | null = null;

  for (const org of existingOrgs) {
    const [invitation, member] = await Promise.all([
      prisma.invitation.findFirst({
        where: { organizationId: org.id, email },
        select: { id: true },
      }),
      prisma.member.findFirst({
        where: { organizationId: org.id, user: { email } },
        select: { id: true },
      }),
    ]);
    if (invitation || member) {
      orgId = org.id;
      const defaultSpace = await prisma.space.findFirst({
        where: { organizationId: org.id, deletingAt: null },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      if (defaultSpace) {
        spaceId = defaultSpace.id;
      }
      break;
    }
  }

  if (!orgId) {
    orgId = newId();
    let slug = toSlug(companyName);
    const existingSlug = await prisma.organization.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (existingSlug) {
      slug = `${slug}-${randomBytes(3).toString("hex")}`;
    }

    await prisma.organization.create({
      data: {
        id: orgId,
        name: companyName,
        slug,
        createdAt: new Date(),
      },
    });

    spaceId = orgId;
    await prisma.space.create({
      data: {
        id: spaceId,
        organizationId: orgId,
        name: companyName,
        isDefault: true,
        createdByUserId: input.inviterUserId,
        createdAt: new Date(),
      },
    });
  }

  if (!spaceId) {
    spaceId = orgId;
    await prisma.space.create({
      data: {
        id: spaceId,
        organizationId: orgId,
        name: companyName,
        isDefault: true,
        createdByUserId: input.inviterUserId,
        createdAt: new Date(),
      },
    });
  }

  // Configure seats on billing account if specified
  if (input.seats !== undefined) {
    await prisma.billingAccount.upsert({
      where: { organizationId: orgId },
      create: {
        organizationId: orgId,
        customerId: `manual_${orgId}`,
        seats: input.seats,
      },
      update: {
        seats: input.seats,
      },
    });
  }

  // Idempotent invitation: reuse active pending invitation if one exists
  const pendingInvite = await prisma.invitation.findFirst({
    where: {
      organizationId: orgId,
      email,
      status: "pending",
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });

  if (pendingInvite) {
    return {
      organizationId: orgId,
      spaceId,
      invitationId: pendingInvite.id,
    };
  }

  // Create new owner invitation
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const newInvite = await prisma.invitation.create({
    data: {
      id: newId(),
      organizationId: orgId,
      spaceId: spaceId ?? undefined,
      email,
      role: "owner",
      status: "pending",
      expiresAt,
      createdAt: new Date(),
      inviterId: input.inviterUserId,
    },
    select: { id: true },
  });

  return {
    organizationId: orgId,
    spaceId,
    invitationId: newInvite.id,
  };
}
