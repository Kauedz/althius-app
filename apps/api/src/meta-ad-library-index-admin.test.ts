import { describe, expect, it, vi } from "vitest";
import {
  getMetaAdLibraryIndexStatusAsAdmin,
  requestMetaAdLibraryIndexAsAdmin,
} from "./meta-ad-library-index-admin.js";

function fakeDeps(isVerifiedAdmin: boolean) {
  const create = vi.fn(async () => ({ id: "run-1" }));
  const prisma = {
    user: {
      findUnique: vi.fn(async () =>
        isVerifiedAdmin
          ? { email: "admin@example.com", emailVerified: true }
          : { email: "member@example.com", emailVerified: true },
      ),
    },
    metaAdLibraryAdvertiser: {
      count: vi.fn(async () => 12),
      aggregate: vi.fn(async () => ({ _sum: { adCount: 40 } })),
    },
    metaAdLibraryIndexRun: {
      findFirst: vi.fn(async () => null),
      create,
    },
  };
  return {
    deps: {
      prisma: prisma as never,
      env: { adminEmails: ["admin@example.com"] } as never,
    },
    create,
  };
}

describe("Meta Ad Library index admin controls", () => {
  it("blocks non-admins with FORBIDDEN", async () => {
    const { deps, create } = fakeDeps(false);
    await expect(requestMetaAdLibraryIndexAsAdmin(deps, "u-member")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("blocks manual Meta Ad Library index runs with PRECONDITION_FAILED instead of queuing stuck runs", async () => {
    const { deps, create } = fakeDeps(true);
    await expect(requestMetaAdLibraryIndexAsAdmin(deps, "u-admin")).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("still allows admins to inspect the current index status", async () => {
    const { deps } = fakeDeps(true);
    const status = await getMetaAdLibraryIndexStatusAsAdmin(deps, "u-admin");
    expect(status.pages).toBe(12);
  });
});
