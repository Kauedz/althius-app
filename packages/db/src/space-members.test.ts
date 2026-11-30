import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./client.js";
import {
  acceptSpaceInvitation,
  cancelSpaceInvitation,
  inviteSpaceMember,
  loadSpaceMembersView,
  removeSpaceMember,
  requireSpaceManager,
  SpaceMembersError,
  setSpaceMemberRole,
} from "./space-members.js";

describe("space-members authorization and isolation", () => {
  it("requireSpaceManager returns isOwner: false for admin and isOwner: true for owner", async () => {
    const adminPrisma = {
      spaceMember: {
        findUnique: vi.fn(async () => ({
          role: "admin",
          organizationId: "org-1",
          member: { role: "admin" },
        })),
      },
    } as unknown as PrismaClient;

    const adminResult = await requireSpaceManager(adminPrisma, {
      spaceId: "space-1",
      userId: "user-admin",
    });
    expect(adminResult.isOwner).toBe(false);

    const ownerPrisma = {
      spaceMember: {
        findUnique: vi.fn(async () => ({
          role: "owner",
          organizationId: "org-1",
          member: { role: "owner" },
        })),
      },
    } as unknown as PrismaClient;

    const ownerResult = await requireSpaceManager(ownerPrisma, {
      spaceId: "space-1",
      userId: "user-owner",
    });
    expect(ownerResult.isOwner).toBe(true);
  });

  it("loadSpaceMembersView hides invitations when caller is not a manager", async () => {
    const prisma = {
      spaceMember: {
        findUnique: vi.fn(async () => ({
          role: "member",
          organizationId: "org-1",
          member: { role: "member" },
        })),
        findMany: vi.fn(async () => [
          {
            userId: "user-1",
            role: "member",
            createdAt: new Date(),
            member: { user: { email: "user1@example.com", name: "User 1" } },
          },
        ]),
      },
      invitation: {
        findMany: vi.fn(async () => [
          {
            id: "secret-token-123",
            email: "secret@example.com",
            role: "admin",
            status: "pending",
            expiresAt: new Date(Date.now() + 10000),
            createdAt: new Date(),
            user: { name: "Inviter" },
          },
        ]),
      },
      billingAccount: {
        findUnique: vi.fn(async () => ({ seats: 5 })),
      },
    } as unknown as PrismaClient;

    const view = await loadSpaceMembersView(prisma, {
      spaceId: "space-1",
      userId: "user-1",
    });
    expect(view.canManage).toBe(false);
    expect(view.invitations).toEqual([]);
    expect(prisma.invitation.findMany).not.toHaveBeenCalled();
  });

  it("setSpaceMemberRole prevents admin from promoting to owner or modifying owner", async () => {
    const prisma = {
      spaceMember: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            // Actor membership (admin)
            role: "admin",
            organizationId: "org-1",
            member: { role: "admin" },
          })
          .mockResolvedValueOnce({
            // Target membership (user to promote)
            role: "member",
            organizationId: "org-1",
            member: { id: "mem-2", role: "member", user: { email: "u2@ex.com", name: "U2" } },
            createdAt: new Date(),
          }),
      },
    } as unknown as PrismaClient;

    await expect(
      setSpaceMemberRole(prisma, {
        spaceId: "space-1",
        actorUserId: "user-admin",
        userId: "user-2",
        role: "owner",
      }),
    ).rejects.toThrow(SpaceMembersError);
  });

  describe("setSpaceMemberRole and the organization's own role", () => {
    /** The actor owns the space; `organizationRole` is what they are in the organization. */
    const promote = async (organizationRole: string) => {
      const memberUpdate = vi.fn();
      const spaceMemberUpdate = vi.fn();
      const tx = {
        spaceMember: { update: spaceMemberUpdate, count: vi.fn(async () => 0) },
        member: { update: memberUpdate },
      };
      const prisma = {
        spaceMember: {
          findUnique: vi
            .fn()
            .mockResolvedValueOnce({
              role: "owner",
              organizationId: "org-1",
              member: { role: organizationRole },
            })
            .mockResolvedValueOnce({
              role: "member",
              organizationId: "org-1",
              member: { id: "mem-2", role: "member", user: { email: "u2@ex.com", name: "U2" } },
              createdAt: new Date(),
            }),
        },
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaClient;
      await setSpaceMemberRole(prisma, {
        spaceId: "space-1",
        actorUserId: "user-1",
        userId: "user-2",
        role: "owner",
      }).catch(() => undefined);
      return { memberUpdate, spaceMemberUpdate };
    };

    it("does not make someone an owner of the organization when only a space owner promotes them", async () => {
      // A member who created a space owns it and nothing wider: promoting themselves there must not reach billing.
      const { memberUpdate, spaceMemberUpdate } = await promote("member");
      expect(spaceMemberUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ data: { role: "owner" } }),
      );
      expect(memberUpdate).not.toHaveBeenCalled();
    });

    it("still carries the promotion to the organization when an owner of the organization makes it", async () => {
      const { memberUpdate } = await promote("owner");
      expect(memberUpdate).toHaveBeenCalledWith({
        where: { id: "mem-2" },
        data: { role: "owner" },
      });
    });
  });

  it("cancelSpaceInvitation only reaches this space's invitations and the organization-wide ones", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      spaceMember: {
        findUnique: vi.fn(async () => ({
          role: "admin",
          organizationId: "org-1",
          member: { role: "admin" },
        })),
      },
      invitation: { updateMany },
    } as unknown as PrismaClient;
    await cancelSpaceInvitation(prisma, {
      spaceId: "space-1",
      userId: "u1",
      invitationId: "inv-1",
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "inv-1",
          organizationId: "org-1",
          OR: [{ spaceId: "space-1" }, { spaceId: null }],
        }),
      }),
    );
  });

  it("removeSpaceMember prevents admin from removing an owner", async () => {
    const prisma = {
      spaceMember: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            // Actor membership (admin)
            role: "admin",
            organizationId: "org-1",
            member: { role: "admin" },
          })
          .mockResolvedValueOnce({
            // Target membership (owner)
            role: "owner",
            organizationId: "org-1",
            member: { id: "mem-owner" },
          }),
      },
    } as unknown as PrismaClient;

    await expect(
      removeSpaceMember(prisma, {
        spaceId: "space-1",
        actorUserId: "user-admin",
        userId: "user-owner",
      }),
    ).rejects.toThrow(SpaceMembersError);
  });

  it("acceptSpaceInvitation preserves existing owner role when accepting member invitation", async () => {
    const expiresAt = new Date(Date.now() + 100000);
    const memberUpsert = vi.fn();
    const spaceMemberUpsert = vi.fn();
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({
          email: "owner@example.com",
          emailVerified: true,
        })),
      },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-1",
          status: "pending",
          expiresAt,
          email: "owner@example.com",
          role: "member",
          organizationId: "org-1",
        })),
        update: vi.fn(),
      },
      space: {
        findMany: vi.fn(async () => [{ id: "space-1" }]),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          member: {
            findUnique: vi.fn(async () => ({ role: "owner" })),
            upsert: memberUpsert,
          },
          spaceMember: {
            findUnique: vi.fn(async () => ({ role: "owner" })),
            upsert: spaceMemberUpsert,
          },
          invitation: {
            update: vi.fn(),
          },
        };
        return await cb(tx);
      }),
    } as unknown as PrismaClient;

    const result = await acceptSpaceInvitation(prisma, {
      invitationId: "inv-1",
      userId: "user-owner",
      email: "owner@example.com",
    });

    expect(result.ok).toBe(true);
    expect(memberUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ role: "owner" }),
        update: { role: "owner" },
      }),
    );
    expect(spaceMemberUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ role: "owner" }),
        update: { role: "owner" },
      }),
    );
  });

  it("acceptSpaceInvitation joins only the space an invitation was made for", async () => {
    const memberUpsert = vi.fn();
    const spaceMemberUpsert = vi.fn();
    const findMany = vi.fn(async () => [{ id: "space-2" }]);
    const prisma = {
      user: { findUnique: vi.fn(async () => ({ email: "new@example.com", emailVerified: true })) },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-2",
          status: "pending",
          expiresAt: new Date(Date.now() + 100000),
          email: "new@example.com",
          role: "member",
          organizationId: "org-1",
          spaceId: "space-2",
        })),
        update: vi.fn(),
      },
      space: { findMany },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) =>
        cb({
          member: { findUnique: vi.fn(async () => null), upsert: memberUpsert },
          spaceMember: { findUnique: vi.fn(async () => null), upsert: spaceMemberUpsert },
          invitation: { update: vi.fn() },
        }),
      ),
    } as unknown as PrismaClient;

    const result = await acceptSpaceInvitation(prisma, {
      invitationId: "inv-2",
      userId: "user-new",
      email: "new@example.com",
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: "org-1", id: "space-2" }),
      }),
    );
    expect(result).toEqual({ ok: true, spaceId: "space-2" });
    expect(spaceMemberUpsert).toHaveBeenCalledTimes(1);
  });

  it("acceptSpaceInvitation makes a Leitor a Leitor in the space and an ordinary member of the organization", async () => {
    const memberUpsert = vi.fn();
    const spaceMemberUpsert = vi.fn();
    const prisma = {
      user: { findUnique: vi.fn(async () => ({ email: "new@example.com", emailVerified: true })) },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-4",
          status: "pending",
          expiresAt: new Date(Date.now() + 100000),
          email: "new@example.com",
          role: "viewer",
          organizationId: "org-1",
          spaceId: "space-2",
        })),
        update: vi.fn(),
      },
      space: { findMany: vi.fn(async () => [{ id: "space-2" }]) },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) =>
        cb({
          member: { findUnique: vi.fn(async () => null), upsert: memberUpsert },
          spaceMember: { findUnique: vi.fn(async () => null), upsert: spaceMemberUpsert },
          invitation: { update: vi.fn() },
        }),
      ),
    } as unknown as PrismaClient;

    await acceptSpaceInvitation(prisma, {
      invitationId: "inv-4",
      userId: "user-new",
      email: "new@example.com",
    });

    expect(memberUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ role: "member" }) }),
    );
    expect(spaceMemberUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ role: "viewer" }) }),
    );
  });

  it("acceptSpaceInvitation reports a space that is gone instead of joining another", async () => {
    const prisma = {
      user: { findUnique: vi.fn(async () => ({ email: "new@example.com", emailVerified: true })) },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-3",
          status: "pending",
          expiresAt: new Date(Date.now() + 100000),
          email: "new@example.com",
          role: "member",
          organizationId: "org-1",
          spaceId: "space-gone",
        })),
        update: vi.fn(),
      },
      space: { findMany: vi.fn(async () => []) },
    } as unknown as PrismaClient;
    await expect(
      acceptSpaceInvitation(prisma, {
        invitationId: "inv-3",
        userId: "user-new",
        email: "new@example.com",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("inviteSpaceMember needs the inviter to manage the space the invitation is for", async () => {
    const findUnique = vi.fn(
      async ({ where }: { where: { spaceId_userId: { spaceId: string } } }) =>
        where.spaceId_userId.spaceId === "space-1"
          ? { role: "admin", organizationId: "org-1", member: { role: "admin" } }
          : { role: "member", organizationId: "org-1", member: { role: "member" } },
    );
    const create = vi.fn();
    const prisma = {
      spaceMember: { findUnique },
      invitation: { create },
    } as unknown as PrismaClient;
    await expect(
      inviteSpaceMember(prisma, {
        spaceId: "space-1",
        targetSpaceId: "space-2",
        inviterUserId: "user-admin",
        email: "someone@example.com",
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(create).not.toHaveBeenCalled();
  });

  it("acceptSpaceInvitation rejects unverified users", async () => {
    const expiresAt = new Date(Date.now() + 100000);
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({
          email: "unverified@example.com",
          emailVerified: false,
        })),
      },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-1",
          status: "pending",
          expiresAt,
          email: "unverified@example.com",
          role: "member",
          organizationId: "org-1",
        })),
      },
    } as unknown as PrismaClient;

    await expect(
      acceptSpaceInvitation(prisma, {
        invitationId: "inv-1",
        userId: "user-unverified",
        email: "unverified@example.com",
      }),
    ).rejects.toThrow("Sign in with the invited email to accept.");
  });

  it("acceptSpaceInvitation compares emails case-insensitively", async () => {
    const expiresAt = new Date(Date.now() + 100000);
    const memberUpsert = vi.fn();
    const spaceMemberUpsert = vi.fn();
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({
          email: "member@example.com",
          emailVerified: true,
        })),
      },
      invitation: {
        findUnique: vi.fn(async () => ({
          id: "inv-1",
          status: "pending",
          expiresAt,
          email: "MEMBER@EXAMPLE.COM",
          role: "member",
          organizationId: "org-1",
        })),
        update: vi.fn(),
      },
      space: {
        findMany: vi.fn(async () => [{ id: "space-1" }]),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          member: {
            findUnique: vi.fn(async () => null),
            upsert: memberUpsert,
          },
          spaceMember: {
            findUnique: vi.fn(async () => null),
            upsert: spaceMemberUpsert,
          },
          invitation: {
            update: vi.fn(),
          },
        };
        return await cb(tx);
      }),
    } as unknown as PrismaClient;

    const result = await acceptSpaceInvitation(prisma, {
      invitationId: "inv-1",
      userId: "user-member",
      email: "Member@Example.Com",
    });

    expect(result.ok).toBe(true);
  });
});
