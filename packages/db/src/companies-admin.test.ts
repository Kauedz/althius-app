import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./client.js";
import {
  CompanyNotFoundError,
  listCompanies,
  provisionCompany,
  updateCompany,
} from "./companies-admin.js";

describe("provisionCompany", () => {
  it("provisions a new organization, default space, billing account and owner invitation", async () => {
    const orgCreate = vi.fn(async ({ data }: any) => ({ ...data }));
    const spaceCreate = vi.fn(async ({ data }: any) => ({ ...data }));
    const billingUpsert = vi.fn(async ({ create }: any) => ({ ...create }));
    const inviteCreate = vi.fn(async ({ data }: any) => ({ ...data, id: "inv-created-1" }));

    const prisma = {
      organization: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => null),
        create: orgCreate,
      },
      space: {
        create: spaceCreate,
        findFirst: vi.fn(async () => null),
      },
      billingAccount: {
        upsert: billingUpsert,
      },
      invitation: {
        findFirst: vi.fn(async () => null),
        create: inviteCreate,
      },
      member: {
        findFirst: vi.fn(async () => null),
      },
    } as unknown as PrismaClient;

    const result = await provisionCompany(prisma, {
      companyName: "Acme Logistics",
      adminEmail: "Admin@Acme.test",
      seats: 5,
      inviterUserId: "operator-1",
    });

    expect(result.invitationId).toBe("inv-created-1");
    expect(result.organizationId).toBeDefined();
    expect(result.spaceId).toBe(result.organizationId);

    expect(orgCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Acme Logistics",
          slug: "acme-logistics",
        }),
      }),
    );
    expect(spaceCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Acme Logistics",
          isDefault: true,
          createdByUserId: "operator-1",
        }),
      }),
    );
    expect(billingUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          seats: 5,
        }),
      }),
    );
    expect(inviteCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "admin@acme.test",
          role: "owner",
          status: "pending",
          inviterId: "operator-1",
        }),
      }),
    );
  });

  it("is idempotent: reuses existing organization and pending invitation", async () => {
    const orgCreate = vi.fn();
    const spaceCreate = vi.fn();
    const inviteCreate = vi.fn();
    const billingUpsert = vi.fn();

    const existingOrgId = "org-existing-1";
    const existingSpaceId = "space-existing-1";
    const existingInviteId = "inv-existing-1";

    const prisma = {
      organization: {
        findMany: vi.fn(async () => [{ id: existingOrgId, name: "Acme Logistics" }]),
        findUnique: vi.fn(async () => ({ id: existingOrgId })),
        create: orgCreate,
      },
      space: {
        create: spaceCreate,
        findFirst: vi.fn(async () => ({ id: existingSpaceId })),
      },
      billingAccount: {
        upsert: billingUpsert,
      },
      invitation: {
        findFirst: vi.fn(async () => ({ id: existingInviteId })),
        create: inviteCreate,
      },
      member: {
        findFirst: vi.fn(async () => null),
      },
    } as unknown as PrismaClient;

    const result = await provisionCompany(prisma, {
      companyName: "acme logistics",
      adminEmail: "admin@acme.test",
      seats: 10,
      inviterUserId: "operator-1",
    });

    expect(result.organizationId).toBe(existingOrgId);
    expect(result.spaceId).toBe(existingSpaceId);
    expect(result.invitationId).toBe(existingInviteId);

    expect(orgCreate).not.toHaveBeenCalled();
    expect(spaceCreate).not.toHaveBeenCalled();
    expect(inviteCreate).not.toHaveBeenCalled();
    expect(billingUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: existingOrgId },
        update: { seats: 10 },
      }),
    );
  });

  it("handles slug collisions by appending random suffix", async () => {
    const orgCreate = vi.fn(async ({ data }: any) => ({ ...data }));

    const prisma = {
      organization: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => ({ id: "another-org-id" })),
        create: orgCreate,
      },
      space: {
        create: vi.fn(async ({ data }: any) => ({ ...data })),
        findFirst: vi.fn(async () => null),
      },
      billingAccount: {
        upsert: vi.fn(),
      },
      invitation: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: any) => ({ ...data, id: "inv-1" })),
      },
      member: {
        findFirst: vi.fn(async () => null),
      },
    } as unknown as PrismaClient;

    await provisionCompany(prisma, {
      companyName: "Acme",
      adminEmail: "admin@acme.test",
      inviterUserId: "operator-1",
    });

    expect(orgCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Acme",
          slug: expect.stringMatching(/^acme-[a-f0-9]{6}$/),
        }),
      }),
    );
  });
});

describe("listCompanies", () => {
  it("tells a company the operator provisioned from a personal account that signed up alone", async () => {
    const prisma = {
      organization: {
        findMany: vi.fn(async () => [
          {
            id: "org-1",
            name: "Acme",
            createdAt: new Date("2026-11-02T10:00:00.000Z"),
            billing: { seats: 5, customerId: "manual_org-1" },
            members: [
              { role: "owner", user: { email: "boss@acme.test" } },
              { role: "member", user: { email: "dev@acme.test" } },
            ],
            invitations: [{ id: "i1" }],
          },
          {
            id: "org-2",
            name: "Personal",
            createdAt: new Date("2026-11-01T10:00:00.000Z"),
            billing: null,
            members: [{ role: "owner", user: { email: "solo@example.test" } }],
            invitations: [],
          },
        ]),
      },
    } as unknown as PrismaClient;

    expect(await listCompanies(prisma)).toEqual([
      {
        organizationId: "org-1",
        name: "Acme",
        kind: "company",
        ownerEmails: ["boss@acme.test"],
        members: 2,
        pendingInvitations: 1,
        seats: 5,
        createdAt: "2026-11-02T10:00:00.000Z",
      },
      {
        organizationId: "org-2",
        name: "Personal",
        kind: "personal",
        ownerEmails: ["solo@example.test"],
        members: 1,
        pendingInvitations: 0,
        seats: null,
        createdAt: "2026-11-01T10:00:00.000Z",
      },
    ]);
  });
});

describe("updateCompany", () => {
  it("renames the organization and its default space and gives it a seat limit of its own", async () => {
    const orgUpdate = vi.fn();
    const spaceUpdateMany = vi.fn();
    const billingUpsert = vi.fn();
    const prisma = {
      organization: { findUnique: vi.fn(async () => ({ id: "org-2" })), update: orgUpdate },
      space: { updateMany: spaceUpdateMany },
      billingAccount: { upsert: billingUpsert },
    } as unknown as PrismaClient;

    await updateCompany(prisma, { organizationId: "org-2", name: " Beta Ltda ", seats: 8 });

    expect(orgUpdate).toHaveBeenCalledWith({ where: { id: "org-2" }, data: { name: "Beta Ltda" } });
    expect(spaceUpdateMany).toHaveBeenCalledWith({
      where: { organizationId: "org-2", isDefault: true },
      data: { name: "Beta Ltda" },
    });
    expect(billingUpsert).toHaveBeenCalledWith({
      where: { organizationId: "org-2" },
      create: { organizationId: "org-2", customerId: "manual_org-2", seats: 8 },
      update: { seats: 8 },
    });
  });

  it("leaves the seats alone when none are given, and fails for an organization that does not exist", async () => {
    const billingUpsert = vi.fn();
    const prisma = {
      organization: { findUnique: vi.fn(async () => ({ id: "org-2" })), update: vi.fn() },
      space: { updateMany: vi.fn() },
      billingAccount: { upsert: billingUpsert },
    } as unknown as PrismaClient;
    await updateCompany(prisma, { organizationId: "org-2", name: "Beta" });
    expect(billingUpsert).not.toHaveBeenCalled();

    const missing = {
      organization: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient;
    await expect(updateCompany(missing, { organizationId: "nope", seats: 3 })).rejects.toThrow(
      CompanyNotFoundError,
    );
  });
});
