import { describe, expect, it, vi } from "vitest";
import { updateAccount } from "./accounts.js";

const day = new Date("2026-11-01T00:00:00.000Z");

function fakePrisma({ taken = false, race = false } = {}) {
  const row = {
    id: "acc-1",
    spaceId: "space-1",
    name: "Acme",
    domain: "acme.example" as string | null,
    segment: null,
    fit: null,
    stage: "discovery",
    wonAt: null,
    archivedAt: null,
    createdByBotId: null,
    createdByUserId: null,
    assignedUserId: null,
    createdAt: day,
    updatedAt: day,
    contacts: [],
    signals: [],
    interactions: [],
  };
  const updateMany = vi.fn(async ({ data }: { data: { domain?: string | null } }) => {
    if (race) throw Object.assign(new Error("unique"), { code: "P2002" });
    if (data.domain !== undefined) row.domain = data.domain;
    return { count: 1 };
  });
  const findFirst = vi.fn(async (args: { where: { NOT?: unknown } }) =>
    args.where.NOT ? (taken ? { name: "Other Co" } : null) : row,
  );
  return { row, updateMany, prisma: { targetAccount: { findFirst, updateMany } } as never };
}

describe("an account's site", () => {
  it("saves a typed address as its bare domain", async () => {
    const { row, prisma } = fakePrisma();
    const result = await updateAccount(prisma, "space-1", {
      id: "acc-1",
      domain: "https://www.Novo-Site.com.br/contato",
    });
    expect(result.ok).toBe(true);
    expect(row.domain).toBe("novo-site.com.br");
  });

  it("removes the site when it is emptied", async () => {
    for (const empty of [null, ""]) {
      const { row, prisma } = fakePrisma();
      const result = await updateAccount(prisma, "space-1", { id: "acc-1", domain: empty });
      expect(result.ok).toBe(true);
      expect(row.domain).toBeNull();
    }
  });

  it("refuses text that is no site instead of erasing the one it has", async () => {
    const { row, updateMany, prisma } = fakePrisma();
    const result = await updateAccount(prisma, "space-1", { id: "acc-1", domain: "not a site" });
    expect(result).toEqual({ ok: false, error: "The site must look like acme.com." });
    expect(updateMany).not.toHaveBeenCalled();
    expect(row.domain).toBe("acme.example");
  });

  it("refuses a site another account of the workspace already has, naming that account", async () => {
    const { updateMany, prisma } = fakePrisma({ taken: true });
    const result = await updateAccount(prisma, "space-1", { id: "acc-1", domain: "other.example" });
    expect(result).toEqual({ ok: false, error: "Other Co already has that site." });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("refuses when another writer takes the site between the check and the save", async () => {
    const { prisma } = fakePrisma({ race: true });
    const result = await updateAccount(prisma, "space-1", { id: "acc-1", domain: "race.example" });
    expect(result).toEqual({ ok: false, error: "Another account already has that site." });
  });
});
