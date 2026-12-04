import type { CnpjBaseResult } from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const base = vi.hoisted(() => ({
  roots: new Map<string, string[]>(),
  rows: [] as CnpjBaseResult[],
  byName: [] as CnpjBaseResult[],
  saved: [] as { id: string; cnpj: string; legalName: string }[],
}));

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof import("@althius/db")>()),
  cnpjRootsByEmailDomain: vi.fn(
    async (_db: unknown, domain: string) => base.roots.get(domain) ?? [],
  ),
  cnpjEstablishmentsByRoots: vi.fn(async (_db: unknown, roots: string[]) =>
    base.rows.filter((row) => roots.includes(row.root)),
  ),
  cnpjNameIndexReady: vi.fn(async () => true),
  cnpjCandidatesForPlaces: vi.fn(async () => base.byName),
  setAccountRegistry: vi.fn(
    async (
      _db: unknown,
      _space: string,
      id: string,
      cnpj: string,
      registry: { legalName: string },
    ) => {
      base.saved.push({ id, cnpj, legalName: registry.legalName });
      return { id };
    },
  ),
}));

const { findReceitaCompany, linkAccountsToReceita, registryOfBase } = await import(
  "./account-receita-link.js"
);

function row(cnpj: string, legalName: string, extra: Partial<CnpjBaseResult> = {}): CnpjBaseResult {
  return {
    cnpj,
    root: cnpj.slice(0, 8),
    headOffice: cnpj.slice(8, 12) === "0001",
    tradeName: null,
    openedAt: "2010-05-01",
    mainCnae: "6201501",
    secondaryCnaes: [],
    state: "SP",
    cityCode: "7107",
    cityName: "SAO PAULO",
    street: "RUA UM",
    number: "10",
    complement: null,
    district: "CENTRO",
    districtKey: "centro",
    postalCode: "01000000",
    phone: "1133334444",
    emailDomain: null,
    legalName,
    size: "01",
    capital: 10000,
    simples: true,
    mei: false,
    ...extra,
  };
}

const db = {} as never;

beforeEach(() => {
  base.roots.clear();
  base.rows = [];
  base.byName = [];
  base.saved = [];
});

describe("finding the Receita company of an account", () => {
  it("takes the one company whose e-mail domain is the account's site, in the account's city", async () => {
    base.roots.set("acme.com.br", ["11222333"]);
    base.rows = [
      row("11222333000181", "ACME SOFTWARE LTDA"),
      row("11222333000262", "ACME SOFTWARE LTDA", { state: "RJ", cityName: "RIO DE JANEIRO" }),
    ];
    const found = await findReceitaCompany(db, {
      name: "Acme",
      domain: "https://www.acme.com.br/",
      location: { city: "Rio de Janeiro", state: "RJ" },
    });
    expect(found?.cnpj).toBe("11222333000262");
  });

  it("trusts a person's work e-mail only when the company's name agrees with the account's", async () => {
    base.roots.set("contab.com.br", ["99888777"]);
    base.rows = [row("99888777000100", "ESCRITORIO CONTABIL SILVA LTDA")];
    const account = { name: "Padaria Estrela", domain: null, location: null };
    expect(await findReceitaCompany(db, account, ["ana@contab.com.br"])).toBeNull();
    base.roots.set("estrela.com.br", ["55444333"]);
    base.rows.push(row("55444333000100", "PADARIA ESTRELA DO SUL LTDA"));
    const found = await findReceitaCompany(db, account, [
      "joao@gmail.com",
      "ana@contab.com.br",
      "rui@estrela.com.br",
    ]);
    expect(found?.cnpj).toBe("55444333000100");
  });

  it("leaves out a domain many companies share and asks by the whole name in the account's state", async () => {
    base.roots.set("host.com.br", ["10000001", "10000002", "10000003", "10000004"]);
    base.byName = [
      row("77666555000100", "TORNEARIA PRECISA LTDA", { tradeName: "TORNEARIA PRECISA" }),
      row("77111111000100", "TORNEARIA PRECISA DO VALE LTDA"),
    ];
    const account = { name: "Tornearia Precisa", domain: "host.com.br", location: { state: "SP" } };
    expect((await findReceitaCompany(db, account))?.cnpj).toBe("77666555000100");
    base.byName.push(row("88999000000100", "TORNEARIA PRECISA ME"));
    expect(await findReceitaCompany(db, account)).toBeNull();
    expect(await findReceitaCompany(db, { ...account, location: null, domain: null })).toBeNull();
  });
});

describe("tying accounts to the Receita base", () => {
  function accounts(list: Array<Record<string, unknown>>, claimed = new Set<string>()) {
    return {
      targetAccount: {
        findMany: vi.fn(async () => list),
        updateMany: vi.fn(async ({ where }: { where: { id: string } }) => {
          if (claimed.has(where.id)) return { count: 0 };
          claimed.add(where.id);
          return { count: 1 };
        }),
        count: vi.fn(async () => 1),
      },
    };
  }

  it("claims each account once, saves the company it fits and leaves the rest for later", async () => {
    base.roots.set("acme.com.br", ["11222333"]);
    base.rows = [row("11222333000181", "ACME SOFTWARE LTDA")];
    const prisma = accounts(
      [
        {
          id: "a1",
          spaceId: "s1",
          name: "Acme",
          domain: "acme.com.br",
          location: null,
          contacts: [],
        },
        { id: "a2", spaceId: "s1", name: "Nada", domain: null, location: null, contacts: [] },
        {
          id: "a3",
          spaceId: "s2",
          name: "Acme",
          domain: "acme.com.br",
          location: null,
          contacts: [],
        },
      ],
      new Set(["a3"]),
    );
    const onLinked = vi.fn();
    const result = await linkAccountsToReceita({ prisma: prisma as never, onLinked });
    expect(result).toEqual({ checked: 2, linked: 1 });
    expect(base.saved).toEqual([
      { id: "a1", cnpj: "11222333000181", legalName: "ACME SOFTWARE LTDA" },
    ]);
    expect(onLinked).toHaveBeenCalledWith("s1");
  });

  it("keeps a CNPJ a person typed while the base was asked", async () => {
    base.roots.set("acme.com.br", ["11222333"]);
    base.rows = [row("11222333000181", "ACME SOFTWARE LTDA")];
    const prisma = accounts([
      {
        id: "a1",
        spaceId: "s1",
        name: "Acme",
        domain: "acme.com.br",
        location: null,
        contacts: [],
      },
    ]);
    prisma.targetAccount.count = vi.fn(async () => 0);
    expect(await linkAccountsToReceita({ prisma: prisma as never })).toEqual({
      checked: 1,
      linked: 0,
    });
    expect(base.saved).toEqual([]);
  });

  it("keeps what the registry says the way an account does", () => {
    expect(registryOfBase(row("11222333000181", "ACME SOFTWARE LTDA"))).toMatchObject({
      legalName: "ACME SOFTWARE LTDA",
      status: "ATIVA",
      cnaeCode: "6201501",
      state: "SP",
      postalCode: "01000000",
      phone: "1133334444",
      simples: true,
      branch: "matriz",
    });
  });
});
