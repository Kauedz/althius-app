import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./client.js";
import { provisionCompany } from "./companies-admin.js";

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
