import { describe, expect, it, vi } from "vitest";
import { addReceitaDetailsToAccount, backfillReceitaPhones } from "./descoberta-accounts.js";

function fakeDb(registryData: unknown, people: Array<{ name: string }> = []) {
  const queryRaw = vi.fn(async (strings: TemplateStringsArray) => {
    const sql = strings.join("?");
    if (sql.includes("cnpj_establishments")) return [{ phone: "1134567890" }];
    if (sql.includes("cnpj_partners"))
      return [
        { name: "MARIA DA SILVA", qualificationText: "Sócio-Administrador", kind: "2" },
        { name: "João Souza", qualificationText: "Sócio", kind: "2" },
      ];
    return [];
  });
  return {
    $queryRaw: queryRaw,
    targetAccount: {
      findFirst: vi.fn(async () => ({ name: "Acme", registryData })),
      findMany: vi
        .fn()
        .mockResolvedValueOnce([
          { id: "a1", name: "Acme", legalIdentifier: "12345678000195", registryData },
        ])
        .mockResolvedValue([]),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => ({})),
    },
    targetContact: {
      findMany: vi.fn(async () => people),
      createMany: vi.fn(async () => ({ count: 1 })),
    },
  };
}

describe("Receita details on an account", () => {
  it("copies the full Receita phone tagged receita and the partners as people, once", async () => {
    const db = fakeDb({ legalName: "ACME LTDA", status: "ATIVA", extra: "kept" }, [
      { name: "JOAO SOUZA" },
    ]);
    const result = await addReceitaDetailsToAccount(db as never, {
      spaceId: "s1",
      accountId: "a1",
      cnpj: "12345678000195",
      userId: "u1",
    });
    expect(result).toEqual({ phone: true, people: 1 });
    expect(db.targetAccount.updateMany).toHaveBeenCalledWith({
      where: { id: "a1", spaceId: "s1" },
      data: {
        registryData: {
          legalName: "ACME LTDA",
          status: "ATIVA",
          extra: "kept",
          phone: "1134567890",
          contacts: [{ kind: "phone", value: "1134567890", source: "receita" }],
        },
      },
    });
    expect(db.targetContact.createMany).toHaveBeenCalledWith({
      data: [
        {
          spaceId: "s1",
          accountId: "a1",
          name: "MARIA DA SILVA",
          role: "Sócio-Administrador",
          createdByUserId: "u1",
        },
      ],
    });
  });

  it("keeps a phone the account already has as primary and appends the Receita one", async () => {
    const db = fakeDb({ legalName: "ACME LTDA", status: "ATIVA", phone: "11999990000" });
    await addReceitaDetailsToAccount(db as never, {
      spaceId: "s1",
      accountId: "a1",
      cnpj: "12345678000195",
    });
    const data = (
      db.targetAccount.updateMany.mock.calls[0] as unknown as [
        { data: { registryData: Record<string, unknown> } },
      ]
    )[0].data.registryData;
    expect(data.phone).toBe("11999990000");
    expect(data.contacts).toEqual([{ kind: "phone", value: "1134567890", source: "receita" }]);
  });

  it("backfills accounts added before, skipping ones that already have it", async () => {
    const fresh = fakeDb({ legalName: "ACME LTDA", status: "ATIVA" });
    expect(await backfillReceitaPhones(fresh as never)).toEqual({ scanned: 1, updated: 1 });
    const done = fakeDb({
      legalName: "ACME LTDA",
      status: "ATIVA",
      phone: "1134567890",
      contacts: [{ kind: "phone", value: "1134567890", source: "receita" }],
    });
    expect(await backfillReceitaPhones(done as never)).toEqual({ scanned: 1, updated: 0 });
  });
});
