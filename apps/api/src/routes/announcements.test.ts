import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "../router.js";

describe("F10 announcements RPC", () => {
  it("returns NOT_FOUND when ANNOUNCEMENTS_ENABLED is false", async () => {
    const router = createRouter({
      prisma: {},
      env: { announcementsEnabled: false },
    } as unknown as RouterDeps);

    await expect(
      call(router.announcements.list, undefined, {
        context: { actor: { userId: "u1", spaceId: "s1" } } as never,
      }),
    ).rejects.toThrow();
  });

  it("blocks non-admin users from admin CRUD and filters active non-dismissed announcements for members", async () => {
    const stored = [
      {
        id: "active-1",
        label: "New",
        title: "DuckDB tools",
        body: "Run SQL on workspace files.",
        ctaLabel: null,
        ctaUrl: null,
        published: true,
        startsAt: null,
        endsAt: null,
        createdAt: new Date("2026-11-18T10:00:00Z"),
        updatedAt: new Date("2026-11-18T10:00:00Z"),
      },
      {
        id: "draft-1",
        label: "Draft",
        title: "Hidden draft",
        body: "Not published yet.",
        ctaLabel: null,
        ctaUrl: null,
        published: false,
        startsAt: null,
        endsAt: null,
        createdAt: new Date("2026-11-18T11:00:00Z"),
        updatedAt: new Date("2026-11-18T11:00:00Z"),
      },
    ];
    const dismissals = new Set<string>();

    const prisma = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "admin-1"
            ? { email: "admin@example.test", emailVerified: true }
            : { email: "user@example.test", emailVerified: true },
        ),
      },
      announcement: {
        findMany: vi.fn(async ({ where }: { where?: { published?: boolean } }) =>
          where?.published ? stored.filter((a) => a.published) : stored,
        ),
        findUnique: vi.fn(
          async ({ where }: { where: { id: string } }) =>
            stored.find((a) => a.id === where.id) ?? null,
        ),
        upsert: vi.fn(
          async ({
            where,
            create,
          }: {
            where: { id: string };
            create: Record<string, unknown>;
          }) => ({
            ...create,
            id: where.id,
            createdAt: new Date("2026-11-18T12:00:00Z"),
            updatedAt: new Date("2026-11-18T12:00:00Z"),
          }),
        ),
      },
      announcementDismissal: {
        findMany: vi.fn(async () =>
          Array.from(dismissals).map((announcementId) => ({ announcementId })),
        ),
        upsert: vi.fn(async ({ create }: { create: { announcementId: string } }) => {
          dismissals.add(create.announcementId);
          return {};
        }),
        deleteMany: vi.fn(async ({ where }: { where: { announcementId: string } }) => {
          dismissals.delete(where.announcementId);
          return { count: 1 };
        }),
      },
    };

    const router = createRouter({
      prisma,
      env: {
        announcementsEnabled: true,
        adminEmails: ["admin@example.test"],
      },
    } as unknown as RouterDeps);

    // Non-admin cannot list drafts or upsert
    await expect(
      call(router.announcements.admin.list, undefined, {
        context: { actor: { userId: "user-1", spaceId: "s1" } } as never,
      }),
    ).rejects.toThrow(/Admins only/);

    await expect(
      call(
        router.announcements.admin.upsert,
        {
          id: "test-ann",
          label: "New",
          title: "Title",
          body: "Body text",
          published: true,
        },
        { context: { actor: { userId: "user-1", spaceId: "s1" } } as never },
      ),
    ).rejects.toThrow(/Admins only/);

    // Admin can list & upsert
    const allAdmin = await call(router.announcements.admin.list, undefined, {
      context: { actor: { userId: "admin-1", spaceId: "s1" } } as never,
    });
    expect(allAdmin).toHaveLength(2);

    // Member sees only published, dismiss hides, restore brings back
    const active = await call(router.announcements.list, undefined, {
      context: { actor: { userId: "user-1", spaceId: "s1" } } as never,
    });
    expect(active.map((a) => a.id)).toEqual(["active-1"]);

    await call(
      router.announcements.dismiss,
      { id: "active-1" },
      { context: { actor: { userId: "user-1", spaceId: "s1" } } as never },
    );
    const afterDismiss = await call(router.announcements.list, undefined, {
      context: { actor: { userId: "user-1", spaceId: "s1" } } as never,
    });
    expect(afterDismiss).toHaveLength(0);

    const withDismissed = await call(
      router.announcements.list,
      { includeDismissed: true },
      { context: { actor: { userId: "user-1", spaceId: "s1" } } as never },
    );
    expect(withDismissed[0]?.dismissed).toBe(true);

    await call(
      router.announcements.restore,
      { id: "active-1" },
      { context: { actor: { userId: "user-1", spaceId: "s1" } } as never },
    );
    const afterRestore = await call(router.announcements.list, undefined, {
      context: { actor: { userId: "user-1", spaceId: "s1" } } as never,
    });
    expect(afterRestore).toHaveLength(1);
  });
});
