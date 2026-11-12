import { ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import {
  grantCreditsAsAdmin,
  listCreditsAsAdmin,
  MAX_ORGANIZATIONS,
  setAllowanceAsAdmin,
} from "./credits-admin.js";

const NOW = new Date("2026-11-21T00:00:00Z");

function deps(options: { admin?: boolean; organizations?: number; known?: boolean } = {}) {
  const create = vi.fn().mockResolvedValue({});
  const upsert = vi.fn().mockResolvedValue({});
  const groupBy = vi.fn().mockResolvedValue([]);
  const total = options.organizations ?? 2;
  const organizations = Array.from({ length: total }, (_, index) => ({
    id: `o${index + 1}`,
    name: `Org ${index + 1}`,
    // The first has an owner; the second shows how an organization with none is listed.
    members: index === 0 ? [{ user: { name: "Ana Lima", email: "ana@example.test" } }] : [],
  }));
  const prisma = {
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ email: "ops@example.test", emailVerified: options.admin !== false }),
    },
    organization: {
      findMany: vi.fn(async (_args: { take: number; select?: Record<string, unknown> }) =>
        organizations.slice(0, _args.take),
      ),
      findUnique: vi.fn().mockResolvedValue(options.known === false ? null : { id: "o1" }),
    },
    platformCreditAccount: {
      findMany: vi.fn().mockResolvedValue([]),
      upsert,
    },
    platformCreditEntry: { groupBy, create },
  };
  return {
    deps: {
      prisma: { ...prisma, $transaction: async (fn: (tx: typeof prisma) => unknown) => fn(prisma) },
      env: { adminEmails: ["ops@example.test"] },
    } as never,
    create,
    upsert,
    groupBy,
    prisma,
  };
}

describe("credits administration", () => {
  it("lists organizations with what each has left, for an admin", async () => {
    const { deps: d } = deps();
    expect(await listCreditsAsAdmin(d, "u1", NOW)).toEqual({
      truncated: false,
      organizations: [
        {
          organizationId: "o1",
          name: "Org 1",
          owner: { name: "Ana Lima", email: "ana@example.test" },
          monthlyAllowance: 1000,
          monthlyRemaining: 1000,
          topup: 0,
          total: 1000,
        },
        {
          organizationId: "o2",
          name: "Org 2",
          owner: null,
          monthlyAllowance: 1000,
          monthlyRemaining: 1000,
          topup: 0,
          total: 1000,
        },
      ],
    });
  });

  it("reads only the owner's name and e-mail of an organization, nothing of its workspace", async () => {
    const { deps: d, prisma } = deps();
    await listCreditsAsAdmin(d, "u1", NOW);
    const query = prisma.organization.findMany.mock.calls[0]![0];
    expect(Object.keys(query.select ?? {}).sort()).toEqual(["id", "members", "name"]);
    expect(query.select?.members).toMatchObject({
      where: { role: "owner" },
      select: { user: { select: { name: true, email: true } } },
    });
  });

  it("reads every balance in a fixed number of queries, however many organizations there are", async () => {
    const small = deps({ organizations: 2 });
    await listCreditsAsAdmin(small.deps, "u1", NOW);
    const large = deps({ organizations: MAX_ORGANIZATIONS });
    await listCreditsAsAdmin(large.deps, "u1", NOW);
    expect(large.groupBy).toHaveBeenCalledTimes(small.groupBy.mock.calls.length);
    expect(large.prisma.platformCreditAccount.findMany).toHaveBeenCalledTimes(1);
  });

  it("says when there are more organizations than it shows", async () => {
    const { deps: d } = deps({ organizations: MAX_ORGANIZATIONS + 5 });
    const result = await listCreditsAsAdmin(d, "u1", NOW);
    expect(result.truncated).toBe(true);
    expect(result.organizations).toHaveLength(MAX_ORGANIZATIONS);
  });

  it("refuses everything to someone who is not an admin, touching nothing", async () => {
    const { deps: d, create, upsert, prisma } = deps({ admin: false });
    await expect(listCreditsAsAdmin(d, "u1", NOW)).rejects.toBeInstanceOf(ORPCError);
    await expect(
      grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, NOW),
    ).rejects.toBeInstanceOf(ORPCError);
    await expect(
      setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: 10 }),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(create).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(prisma.organization.findMany).not.toHaveBeenCalled();
  });

  it("adds a top-up that is its own entry each time, with the admin who gave it", async () => {
    const { deps: d, create } = deps();
    await grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, NOW);
    await grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, NOW);
    expect(create).toHaveBeenCalledTimes(2);
    const sources = create.mock.calls.map(
      (call) => (call[0] as { data: { source: string } }).data.source,
    );
    expect(new Set(sources).size).toBe(2);
    expect(create.mock.calls[0]![0]).toMatchObject({
      data: { organizationId: "o1", kind: "grant", credits: 50, userId: "u1" },
    });
  });

  it("refuses a grant or an allowance for an organization that does not exist", async () => {
    const { deps: d, create, upsert } = deps({ known: false });
    await expect(
      grantCreditsAsAdmin(d, "u1", { organizationId: "nope", credits: 5 }, NOW),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      setAllowanceAsAdmin(d, "u1", { organizationId: "nope", monthlyAllowance: 5 }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(create).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("sets or clears an organization's own allowance, and journals who did it", async () => {
    const { deps: d, upsert, create } = deps();
    await setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: 300 }, NOW);
    expect(upsert).toHaveBeenLastCalledWith({
      where: { organizationId: "o1" },
      create: { organizationId: "o1", monthlyAllowance: 300 },
      update: { monthlyAllowance: 300 },
    });
    expect(create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ kind: "allowance", credits: 300, userId: "u1" }),
    });
    await setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: null }, NOW);
    expect(upsert).toHaveBeenLastCalledWith({
      where: { organizationId: "o1" },
      create: { organizationId: "o1", monthlyAllowance: null },
      update: { monthlyAllowance: null },
    });
    expect(create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ action: "allowance.default", credits: 0 }),
    });
  });
});
