import { describe, expect, it, vi } from "vitest";
import { listWonCompanies, setAccountWon, toAccountDto } from "./accounts.js";

const day = new Date("2026-11-01T00:00:00.000Z");

function fakePrisma(initial: { wonAt: Date | null; stage?: string } = { wonAt: null }) {
  const row = {
    id: "acc-1",
    spaceId: "space-1",
    name: "Acme",
    domain: "acme.example",
    segment: null,
    fit: null,
    stage: initial.stage ?? "in_crm",
    wonAt: initial.wonAt,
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
  const updateMany = vi.fn(async ({ data }: { data: { wonAt?: Date | null } }) => {
    row.wonAt = data.wonAt ?? null;
    return { count: 1 };
  });
  const findFirst = vi.fn(async (args: { where: { spaceId: string } }) =>
    args.where.spaceId === "space-1" ? row : null,
  );
  return {
    row,
    updateMany,
    prisma: { targetAccount: { findFirst, updateMany, findMany: vi.fn() } },
  };
}

describe("setAccountWon", () => {
  it("marks the account itself won and leaves its stage alone, so it can be In CRM and won", async () => {
    const { row, prisma } = fakePrisma();
    const result = await setAccountWon(prisma as never, "space-1", "acc-1", true, day);
    expect(result.ok).toBe(true);
    expect(row.wonAt).toEqual(day);
    expect(row.stage).toBe("in_crm");
    const dto = toAccountDto(row as never, new Date());
    expect(dto.stage).toBe("in_crm");
    expect(dto.wonAt).toBe(day.toISOString());
  });

  it("keeps the first date and writes nothing when it is won again", async () => {
    const { row, prisma, updateMany } = fakePrisma({ wonAt: day });
    await setAccountWon(prisma as never, "space-1", "acc-1", true, new Date("2027-01-01"));
    expect(row.wonAt).toEqual(day);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("takes the win back, and a win never made needs no write", async () => {
    const won = fakePrisma({ wonAt: day });
    await setAccountWon(won.prisma as never, "space-1", "acc-1", false);
    expect(won.row.wonAt).toBeNull();
    const never = fakePrisma();
    await setAccountWon(never.prisma as never, "space-1", "acc-1", false);
    expect(never.updateMany).not.toHaveBeenCalled();
  });

  it("does not touch an account of another space", async () => {
    const { prisma, updateMany } = fakePrisma();
    const result = await setAccountWon(prisma as never, "space-2", "acc-1", true);
    expect(result.ok).toBe(false);
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("listWonCompanies", () => {
  it("reads the traits the records have, newest win first, for the space's won and not archived accounts", async () => {
    const findMany = vi.fn(async () => [
      {
        name: "Acme",
        segment: "Plásticos",
        registryData: { legalName: "Acme", status: "ATIVA", size: "MEDIO" },
        location: { country: "BR", source: "manual", city: "Campinas", state: "SP" },
      },
      { name: "Beta", segment: null, registryData: null, location: null },
    ]);
    const companies = await listWonCompanies({ targetAccount: { findMany } } as never, "space-1");
    expect(companies).toEqual([
      { name: "Acme", sector: "Plásticos", size: "MEDIO", city: "Campinas", state: "SP" },
      { name: "Beta", sector: null, size: null, city: null, state: null },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { spaceId: "space-1", wonAt: { not: null }, archivedAt: null },
        orderBy: [{ wonAt: "desc" }, { id: "desc" }],
      }),
    );
  });
});
