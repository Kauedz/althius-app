import { describe, expect, it, vi } from "vitest";
import { importAccounts } from "./accounts-import.js";

function syntheticCnpj(seed: number): string {
  const root = String(20_000_000 + seed).padStart(8, "0");
  const base12 = `${root}0001`;
  const digits = base12.split("").map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = digits.reduce((sum, digit, idx) => sum + digit * w1[idx]!, 0) % 11;
  const dv1 = r1 < 2 ? 0 : 11 - r1;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r2 = [...digits, dv1].reduce((sum, digit, idx) => sum + digit * w2[idx]!, 0) % 11;
  const dv2 = r2 < 2 ? 0 : 11 - r2;
  return `${base12}${dv1}${dv2}`;
}

function matchesWhere(acc: Record<string, unknown>, where: Record<string, unknown>): boolean {
  if (where.id && acc.id !== where.id) return false;
  if (where.spaceId && acc.spaceId !== where.spaceId) return false;
  if ("archivedAt" in where && where.archivedAt === null && acc.archivedAt !== null) return false;
  if ("legalIdentifier" in where && acc.legalIdentifier !== where.legalIdentifier) return false;
  if ("domain" in where && acc.domain !== where.domain) return false;
  if (where.name && typeof where.name === "object") {
    const equals = String((where.name as { equals?: string }).equals ?? "").toLowerCase();
    if (String(acc.name ?? "").toLowerCase() !== equals) return false;
  }
  if (Array.isArray(where.OR)) {
    const clauses = where.OR as Array<Record<string, unknown>>;
    if (!clauses.some((clause) => matchesWhere(acc, clause))) return false;
  }
  return true;
}

function createInMemoryPrisma(initialAccounts: Array<Record<string, unknown>> = []) {
  const accounts = [...initialAccounts];
  let nextId = 1;
  const targetAccount = {
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      return accounts.find((acc) => matchesWhere(acc, where)) ?? null;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const created = {
        id: `acc-${nextId++}`,
        archivedAt: null,
        ...data,
      };
      accounts.push(created);
      return created;
    }),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const acc of accounts) {
          if (matchesWhere(acc, where)) {
            Object.assign(acc, data);
            count += 1;
          }
        }
        return { count };
      },
    ),
  };
  const targetContact = {
    findFirst: vi.fn(async () => null),
    findMany: vi.fn(async () => []),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: `contact-${nextId++}`,
      ...data,
    })),
  };
  return { prisma: { targetAccount, targetContact } as never, accounts, targetAccount };
}

describe("importAccounts CNPJ deduplication and resumable checkpoints", () => {
  it("deduplicates by normalized 14-digit CNPJ against existing accounts and within the same batch", async () => {
    const existingCnpj = syntheticCnpj(1);
    const freshCnpj = syntheticCnpj(2);
    const { prisma, accounts, targetAccount } = createInMemoryPrisma([
      {
        id: "acc-existing",
        spaceId: "space-1",
        name: "Empresa Ja Cadastrada",
        domain: null,
        legalIdentifier: existingCnpj,
        archivedAt: null,
      },
    ]);

    const formattedExisting = `${existingCnpj.slice(0, 2)}.${existingCnpj.slice(2, 5)}.${existingCnpj.slice(5, 8)}/${existingCnpj.slice(8, 12)}-${existingCnpj.slice(12)}`;

    const result = await importAccounts(
      prisma,
      "space-1",
      [
        { name: "Nome Diferente Mas Mesmo CNPJ", cnpj: formattedExisting },
        { name: "Empresa Nova", cnpj: freshCnpj, city: "Curitiba", state: "PR", size: "EPP" },
        { name: "Empresa Nova Repetida", cnpj: freshCnpj },
        { name: "Empresa CNPJ Invalido", cnpj: "11.222.333/0001-99" },
      ],
      {},
    );

    expect(result).toEqual({
      created: 1,
      existing: 2,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [{ row: 4, reason: "Invalid CNPJ" }],
    });
    expect(targetAccount.create).toHaveBeenCalledTimes(1);
    expect(accounts).toHaveLength(2);
    expect(accounts[1]).toMatchObject({
      name: "Empresa Nova",
      legalIdentifier: freshCnpj,
      location: { country: "BR", source: "import", city: "Curitiba", state: "PR" },
      registryData: { legalName: "Empresa Nova", status: "ATIVA", size: "EPP" },
    });
  });

  it("backfills legalIdentifier when matching an existing account by domain without CNPJ", async () => {
    const cnpj = syntheticCnpj(10);
    const { prisma, accounts, targetAccount } = createInMemoryPrisma([
      {
        id: "acc-domain",
        spaceId: "space-1",
        name: "Solar Co",
        domain: "solar.example.test",
        legalIdentifier: null,
        archivedAt: null,
      },
    ]);

    const result = await importAccounts(
      prisma,
      "space-1",
      [{ name: "Solar Co", domain: "solar.example.test", cnpj }],
      {},
    );

    expect(result).toMatchObject({ created: 0, existing: 1, rejected: [] });
    expect(targetAccount.updateMany).toHaveBeenCalledWith({
      where: { id: "acc-domain", spaceId: "space-1", legalIdentifier: null },
      data: { legalIdentifier: cnpj },
    });
    expect(accounts[0]?.legalIdentifier).toBe(cnpj);
  });

  it("supports resumable checkpoints without reprocessing earlier rows or duplicating accounts", async () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      name: `Empresa ${index + 1}`,
      cnpj: syntheticCnpj(50 + index),
    }));
    const { prisma, accounts } = createInMemoryPrisma();
    const checkpoints: number[] = [];

    let lastResult = {
      created: 0,
      existing: 0,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [] as Array<{ row: number; reason: string }>,
    };
    let nextRowIndex = 0;

    // onRowProcessed receives nextIndex (1..6). Fail when row 4 finishes (nextIndex === 4) before saving it.
    await expect(
      importAccounts(
        prisma,
        "space-1",
        rows,
        {},
        {
          onRowProcessed: async (nextIndex, currentResult) => {
            if (nextIndex === 4) {
              throw new Error("Simulated timeout at row 4");
            }
            checkpoints.push(nextIndex);
            nextRowIndex = nextIndex;
            lastResult = { ...currentResult, rejected: [...currentResult.rejected] };
          },
        },
      ),
    ).rejects.toThrow("Simulated timeout");

    expect(nextRowIndex).toBe(3);

    const resumed = await importAccounts(
      prisma,
      "space-1",
      rows,
      {},
      {
        startIndex: nextRowIndex,
        initialResult: lastResult,
        onRowProcessed: async (nextIndex) => {
          checkpoints.push(nextIndex);
        },
      },
    );

    expect(resumed.rejected).toEqual([]);
    expect(accounts).toHaveLength(6);
    expect(resumed.created + resumed.existing).toBe(6);
    expect(checkpoints).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
