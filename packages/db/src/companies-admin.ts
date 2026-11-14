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

  // The billing account is what marks a company as the operator's: it is always written, with or without a seat limit.
  await prisma.billingAccount.upsert({
    where: { organizationId: orgId },
    create: {
      organizationId: orgId,
      customerId: `${MANUAL_CUSTOMER_PREFIX}${orgId}`,
      seats: input.seats ?? null,
    },
    update: input.seats === undefined ? {} : { seats: input.seats },
  });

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

/** One organization as the operator sees it: a company they provisioned, or a personal account that signed up alone. */
export interface CompanySummary {
  organizationId: string;
  name: string;
  /** `company` when the operator provisioned it (it has a seat limit of their own), `personal` otherwise. */
  kind: "company" | "personal";
  ownerEmails: string[];
  members: number;
  pendingInvitations: number;
  /** The most people it may have; null means no limit. */
  seats: number | null;
  createdAt: string;
}

/** The billing customer id every company the operator provisions carries; it is what tells it from a personal account. */
export const MANUAL_CUSTOMER_PREFIX = "manual_";

/** Every organization, the newest first, so the operator can see companies and personal accounts side by side. */
export async function listCompanies(prisma: PrismaClient): Promise<CompanySummary[]> {
  const rows = await prisma.organization.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      name: true,
      createdAt: true,
      billing: { select: { seats: true, customerId: true } },
      members: { select: { role: true, user: { select: { email: true } } } },
      invitations: {
        where: { status: "pending", expiresAt: { gt: new Date() } },
        select: { id: true },
      },
    },
  });
  return rows.map((row) => ({
    organizationId: row.id,
    name: row.name,
    kind: row.billing?.customerId.startsWith(MANUAL_CUSTOMER_PREFIX) ? "company" : "personal",
    ownerEmails: row.members
      .filter((member) => member.role.split(",").includes("owner"))
      .map((member) => member.user.email),
    members: row.members.length,
    pendingInvitations: row.invitations.length,
    seats: row.billing?.seats ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export class CompanyNotFoundError extends Error {
  constructor() {
    super("Company not found.");
    this.name = "CompanyNotFoundError";
  }
}

/**
 * Renames an organization and sets its seat limit. An account that signed up alone becomes a company the operator
 * manages by being given a limit of its own: its default space takes the new name too.
 */
export async function updateCompany(
  prisma: PrismaClient,
  input: { organizationId: string; name?: string | undefined; seats?: number | null | undefined },
): Promise<void> {
  const organization = await prisma.organization.findUnique({
    where: { id: input.organizationId },
    select: { id: true },
  });
  if (!organization) throw new CompanyNotFoundError();
  const name = input.name?.trim();
  if (name) {
    await prisma.organization.update({ where: { id: organization.id }, data: { name } });
    await prisma.space.updateMany({
      where: { organizationId: organization.id, isDefault: true },
      data: { name },
    });
  }
  if (input.seats !== undefined) {
    await prisma.billingAccount.upsert({
      where: { organizationId: organization.id },
      create: {
        organizationId: organization.id,
        customerId: `${MANUAL_CUSTOMER_PREFIX}${organization.id}`,
        seats: input.seats,
      },
      update: { seats: input.seats },
    });
  }
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
}

/** The invitations of an organization that can still be accepted, the newest first. */
export async function listPendingInvitations(
  prisma: PrismaClient,
  organizationId: string,
): Promise<PendingInvitation[]> {
  const rows = await prisma.invitation.findMany({
    where: { organizationId, status: "pending", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, email: true, role: true, expiresAt: true },
  });
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role ?? "member",
    expiresAt: row.expiresAt.toISOString(),
  }));
}

export interface InvitationToSend {
  id: string;
  email: string;
  role: string;
  organizationName: string;
  inviterId: string;
}

/**
 * A pending invitation about to be sent again, with its validity renewed for another seven days, so one that expired
 * while the e-mail sat unread can be sent again. Null for one that was accepted, canceled or does not exist.
 */
export async function renewInvitationToSend(
  prisma: PrismaClient,
  invitationId: string,
): Promise<InvitationToSend | null> {
  const invitation = await prisma.invitation.findUnique({
    where: { id: invitationId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      inviterId: true,
      organization: { select: { name: true } },
    },
  });
  if (invitation?.status !== "pending") return null;
  await prisma.invitation.update({
    where: { id: invitation.id },
    data: { expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
  });
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role ?? "member",
    organizationName: invitation.organization.name,
    inviterId: invitation.inviterId,
  };
}
