import { ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { grantCreditsAsAdmin, listCreditsAsAdmin, setAllowanceAsAdmin } from "./credits-admin.js";

function deps(options: { admin?: boolean } = {}) {
  const create = vi.fn().mockResolvedValue({});
  const upsert = vi.fn().mockResolvedValue({});
  const prisma = {
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ email: "ops@example.test", emailVerified: options.admin !== false }),
    },
    organization: {
      findMany: vi.fn().mockResolvedValue([
        { id: "o1", name: "Acme" },
        { id: "o2", name: "Beta" },
      ]),
      findUnique: vi.fn().mockResolvedValue({ id: "o1" }),
    },
    platformCreditAccount: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert,
    },
    platformCreditEntry: {
      groupBy: vi.fn().mockResolvedValue([]),
      create,
    },
  };
  return {
    deps: { prisma, env: { adminEmails: ["ops@example.test"] } } as never,
    create,
    upsert,
    prisma,
  };
}

describe("credits administration", () => {
  it("lists every organization with what it has left, for an admin", async () => {
    const { deps: d } = deps();
    const rows = await listCreditsAsAdmin(d, "u1", new Date("2026-11-21T00:00:00Z"));
    expect(rows).toEqual([
      {
        organizationId: "o1",
        name: "Acme",
        monthlyAllowance: 100,
        monthlyRemaining: 100,
        topup: 0,
        total: 100,
      },
      {
        organizationId: "o2",
        name: "Beta",
        monthlyAllowance: 100,
        monthlyRemaining: 100,
        topup: 0,
        total: 100,
      },
    ]);
  });

  it("refuses everything to someone who is not an admin, touching nothing", async () => {
    const { deps: d, create, upsert, prisma } = deps({ admin: false });
    await expect(listCreditsAsAdmin(d, "u1", new Date())).rejects.toBeInstanceOf(ORPCError);
    await expect(
      grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, new Date()),
    ).rejects.toBeInstanceOf(ORPCError);
    await expect(
      setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: 10 }),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(create).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(prisma.organization.findMany).not.toHaveBeenCalled();
  });

  it("adds a top-up that is its own entry each time it is given", async () => {
    const { deps: d, create } = deps();
    await grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, new Date());
    await grantCreditsAsAdmin(d, "u1", { organizationId: "o1", credits: 50 }, new Date());
    expect(create).toHaveBeenCalledTimes(2);
    const sources = create.mock.calls.map(
      (call) => (call[0] as { data: { source: string } }).data.source,
    );
    expect(new Set(sources).size).toBe(2);
    expect(create.mock.calls[0]![0]).toMatchObject({
      data: { organizationId: "o1", kind: "grant", credits: 50 },
    });
  });

  it("refuses a grant to an organization that does not exist", async () => {
    const { deps: d, prisma, create } = deps();
    prisma.organization.findUnique.mockResolvedValue(null as never);
    await expect(
      grantCreditsAsAdmin(d, "u1", { organizationId: "nope", credits: 5 }, new Date()),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(create).not.toHaveBeenCalled();
  });

  it("sets or clears an organization's own monthly allowance", async () => {
    const { deps: d, upsert } = deps();
    await setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: 300 });
    expect(upsert).toHaveBeenLastCalledWith({
      where: { organizationId: "o1" },
      create: { organizationId: "o1", monthlyAllowance: 300 },
      update: { monthlyAllowance: 300 },
    });
    await setAllowanceAsAdmin(d, "u1", { organizationId: "o1", monthlyAllowance: null });
    expect(upsert).toHaveBeenLastCalledWith({
      where: { organizationId: "o1" },
      create: { organizationId: "o1", monthlyAllowance: null },
      update: { monthlyAllowance: null },
    });
  });
});
