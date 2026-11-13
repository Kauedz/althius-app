import { ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import {
  grantCreditsAsAdmin,
  listCreditsAsAdmin,
  MAX_ORGANIZATIONS,
  setAllowanceAsAdmin,
  setCostCapAsAdmin,
} from "./credits-admin.js";

const NOW = new Date("2026-11-21T00:00:00Z");

function deps(options: { admin?: boolean; organizations?: number; known?: boolean } = {}) {
  const create = vi.fn().mockResolvedValue({});
  const upsert = vi.fn().mockResolvedValue({});
  const groupBy = vi.fn().mockResolvedValue([]);
  const costGroupBy = vi.fn(async (args: { where: { costBrlMicros?: unknown } }) =>
    // Reais-priced rows first; a row written before the rate was kept is priced in dollars.
    args.where.costBrlMicros === null
      ? []
      : [
          { organizationId: "o1", provider: "kipflow", _sum: { costBrlMicros: 12_500_000n } },
          { organizationId: "o1", provider: "treg", _sum: { costBrlMicros: 2_250_000n } },
        ],
  );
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
    platformProviderCost: { groupBy: costGroupBy },
    deploymentSettings: { findUnique: vi.fn().mockResolvedValue(null) },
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
          // R$ 14,75 of R$ 100: what each paid service cost, in reais, and the default ceiling.
          cost: { kipflow: 12.5, treg: 2.25, apify: 0, total: 14.75, cap: 100, ownCap: false },
        },
        {
          organizationId: "o2",
          name: "Org 2",
          owner: null,
          monthlyAllowance: 1000,
          monthlyRemaining: 1000,
          topup: 0,
          total: 1000,
          cost: { kipflow: 0, treg: 0, apify: 0, total: 0, cap: 100, ownCap: false },
        },
      ],
    });
  });

  it("sets one organization's ceiling for the data services in centavos, or clears it to follow the deployment's", async () => {
    const { deps: d, upsert } = deps();
    await setCostCapAsAdmin(d, "u1", { organizationId: "o1", capBrl: 250.5 });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ update: { providerCostCapBrlCents: 25_050 } }),
    );
    await setCostCapAsAdmin(d, "u1", { organizationId: "o1", capBrl: null });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ update: { providerCostCapBrlCents: null } }),
    );
  });

  it("refuses to set a ceiling for someone who is not an admin, or for an organization that does not exist", async () => {
    const stranger = deps({ admin: false });
    await expect(
      setCostCapAsAdmin(stranger.deps, "u1", { organizationId: "o1", capBrl: 1 }),
    ).rejects.toBeInstanceOf(ORPCError);
    const missing = deps({ known: false });
    await expect(
      setCostCapAsAdmin(missing.deps, "u1", { organizationId: "nope", capBrl: 1 }),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(stranger.upsert).not.toHaveBeenCalled();
    expect(missing.upsert).not.toHaveBeenCalled();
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
    // One read of the accounts for the credits and one for the ceilings, however many organizations.
    expect(large.prisma.platformCreditAccount.findMany).toHaveBeenCalledTimes(2);
    expect(large.prisma.platformProviderCost.groupBy).toHaveBeenCalledTimes(2);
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
