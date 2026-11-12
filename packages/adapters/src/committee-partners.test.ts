import { describe, expect, it, vi } from "vitest";
import { recordPartners } from "./committee-partners.js";
import type { CompanyRegistryProvider } from "./company-registry.js";

function database(
  account: Record<string, unknown> | null,
  known: Array<Record<string, unknown>> = [],
) {
  const rows: Array<Record<string, unknown>> = [...known];
  const withAccount = (row: Record<string, unknown>) => ({
    handles: [],
    account: { name: "Acme Cargas" },
    ...row,
  });
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  return {
    rows,
    prisma: {
      targetAccount: { findFirst: vi.fn(async () => account) },
      targetContact: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const row = rows.find((candidate) => matches(candidate, where));
          return row ? withAccount(row) : null;
        }),
        findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) =>
          rows.filter((row) => matches(row, where ?? {})).map(withAccount),
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `c-${rows.length + 1}`, createdAt: new Date(), photo: null, ...data };
          rows.push(row);
          return withAccount(row);
        }),
        update: vi.fn(),
      },
    } as never,
  };
}

const ACCOUNT = { id: "acc-1", name: "Acme Cargas", legalIdentifier: "11222333000181" };
const base = { context: { spaceId: "ws_1", userId: "u1" }, botId: "bot-1" };

const registry = (partners: CompanyRegistryProvider["partners"]): CompanyRegistryProvider => ({
  lookup: vi.fn(),
  partners,
});

describe("committee_partners", () => {
  it("records the partners as suggestions with their qualification, free, and tells which are new", async () => {
    const db = database(ACCOUNT, [
      { id: "c-0", spaceId: "ws_1", accountId: "acc-1", name: "Maria Inventada Souza" },
    ]);
    const result = (await recordPartners({
      ...base,
      prisma: db.prisma,
      registry: registry(async () => [
        { name: "MARIA INVENTADA SOUZA", role: "Sócio-Administrador" },
        { name: "CARLOS INVENTADO LIMA", role: "Sócio" },
      ]),
      args: { accountId: "acc-1" },
    })) as {
      people: Array<{ name: string; new: boolean }>;
      recorded: number;
      creditsSpent: number;
    };
    // The partner the account already had is the same person, whatever the capitals; only the other is added.
    expect(db.rows.map((row) => row.name)).toEqual([
      "Maria Inventada Souza",
      "CARLOS INVENTADO LIMA",
    ]);
    expect(db.rows[1]).toMatchObject({
      role: "Sócio",
      committeeStatus: "suggested",
      createdByBotId: "bot-1",
      email: null,
      phone: null,
    });
    expect(result.people.map((person) => person.new)).toEqual([false, true]);
    expect(result.recorded).toBe(1);
    expect(result.creditsSpent).toBe(0);
  });

  it("tells the bot to offer the e-mail and phone search, and how to run it for the new partners only", async () => {
    const result = (await recordPartners({
      ...base,
      prisma: database(ACCOUNT).prisma,
      registry: registry(async () => [{ name: "CARLOS INVENTADO LIMA", role: "Sócio" }]),
      args: { accountId: "acc-1" },
    })) as { next: string };
    expect(result.next).toContain("offer, in one short sentence");
    expect(result.next).toContain("wait for the yes");
    expect(result.next).toContain("committee_find");
    expect(result.next).toContain("contactIds");
    expect(result.next).toContain("do not search for new people");
  });

  it("asks for the CNPJ first when the account has none, instead of guessing a company", async () => {
    const lookup = vi.fn();
    const db = database({ ...ACCOUNT, legalIdentifier: null });
    const result = (await recordPartners({
      ...base,
      prisma: db.prisma,
      registry: registry(lookup),
      args: { accountId: "acc-1" },
    })) as { reason: string; guidance: string };
    expect(result.reason).toBe("no_cnpj");
    expect(result.guidance).toContain("Do not guess a CNPJ");
    expect(lookup).not.toHaveBeenCalled();
    expect(db.rows).toEqual([]);
  });

  it("says plainly when no person is listed, and when the registry does not answer", async () => {
    const none = (await recordPartners({
      ...base,
      prisma: database(ACCOUNT).prisma,
      registry: registry(async () => []),
      args: { accountId: "acc-1" },
    })) as { reason: string };
    expect(none.reason).toBe("none_listed");
    const down = (await recordPartners({
      ...base,
      prisma: database(ACCOUNT).prisma,
      registry: registry(async () => {
        throw new Error("down");
      }),
      args: { accountId: "acc-1" },
    })) as { reason: string; guidance: string };
    expect(down.reason).toBe("unavailable");
    // Never a supplier's name to the person.
    expect(down.guidance).toContain("without naming any source");
    expect(down.guidance).not.toMatch(/brasilapi|receitaws/i);
  });

  it("refuses an account that is not in this workspace, and works without a registry", async () => {
    expect(
      await recordPartners({
        ...base,
        prisma: database(null).prisma,
        registry: registry(async () => []),
        args: { accountId: "acc-9" },
      }),
    ).toEqual({ error: "Account not found." });
    const result = (await recordPartners({
      ...base,
      prisma: database(ACCOUNT).prisma,
      registry: undefined,
      args: { accountId: "acc-1" },
    })) as { reason: string };
    expect(result.reason).toBe("not_available");
  });

  it("records at most ten partners", async () => {
    const db = database(ACCOUNT);
    const many = Array.from({ length: 14 }, (_, index) => ({ name: `PESSOA INVENTADA ${index}` }));
    await recordPartners({
      ...base,
      prisma: db.prisma,
      registry: registry(async () => many),
      args: { accountId: "acc-1" },
    });
    expect(db.rows).toHaveLength(10);
  });
});
