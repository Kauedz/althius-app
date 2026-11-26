import { describe, expect, it, vi } from "vitest";
import { findCnpjLocally } from "./local-cnpj-finder.js";

const row = (over: Record<string, unknown>) => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: null,
  legalName: null,
  openedAt: "2015-03-02",
  mainCnae: "4930201",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "7107",
  street: "RUA DAS FLORES",
  number: "100",
  complement: null,
  district: "CENTRO",
  districtKey: "centro",
  postalCode: "01310100",
  phone: null,
  cityName: "SAO PAULO",
  size: "03",
  capital: null,
  simples: false,
  mei: false,
  ...over,
});

/** A database that answers the question of the name indexes, and the candidates it is given. */
function database(rows: Record<string, unknown>[], indexReady = true) {
  const queryRaw = vi.fn(async (strings: TemplateStringsArray | { strings?: string[] }) => {
    const text = Array.isArray(strings) ? strings.join("?") : JSON.stringify(strings);
    return text.includes("pg_class") ? [{ ready: indexReady ? 2 : 0 }] : rows;
  });
  return { db: { $queryRaw: queryRaw } as never, queryRaw };
}

const place = { name: "Acme Cargas Pesadas", city: "São Paulo", state: "sp" };

describe("finding the CNPJ in the registry's data kept in the database", () => {
  it("finds the company whose name has every word of the account's, in its city", async () => {
    const { db } = database([
      row({ legalName: "ACME CARGAS PESADAS LTDA", tradeName: "ACME CARGAS" }),
    ]);
    expect(await findCnpjLocally(db, place)).toEqual({
      cnpj: "11222333000181",
      legalName: "ACME CARGAS PESADAS LTDA",
      city: "SAO PAULO",
      method: "name",
    });
  });

  it("takes the head office when the company has branches, whichever the rows list first", async () => {
    const { db } = database([
      row({ cnpj: "11222333000262", headOffice: false, legalName: "ACME CARGAS PESADAS LTDA" }),
      row({ cnpj: "11222333000181", headOffice: true, legalName: "ACME CARGAS PESADAS LTDA" }),
    ]);
    expect((await findCnpjLocally(db, place))?.cnpj).toBe("11222333000181");
  });

  it("answers nothing when two companies fit: a wrong CNPJ brings another company's partners", async () => {
    const { db } = database([
      row({ legalName: "ACME CARGAS PESADAS LTDA" }),
      row({ cnpj: "99888777000100", root: "99888777", legalName: "ACME CARGAS PESADAS EIRELI" }),
    ]);
    expect(await findCnpjLocally(db, place)).toBeNull();
  });

  it("answers nothing when the name fits only in part", async () => {
    const { db } = database([row({ legalName: "ACME CARGAS LEVES LTDA" })]);
    expect(await findCnpjLocally(db, place)).toBeNull();
    expect(await findCnpjLocally(database([]).db, place)).toBeNull();
  });

  it("takes the same phone as enough, and the same CEP alone as not", async () => {
    const byPhone = database([
      row({ legalName: "OUTRO NOME EMPRESARIAL LTDA", phone: "1133334444" }),
    ]);
    expect(
      (await findCnpjLocally(byPhone.db, { ...place, name: "Acme Cargas", phone: "1133334444" }))
        ?.method,
    ).toBe("phone");
    const byCep = database([row({ legalName: "ACME TRANSPORTES LTDA" })]);
    expect(
      await findCnpjLocally(byCep.db, { ...place, name: "Acme Cargas", postalCode: "01310100" }),
    ).toBeNull();
  });

  it("looks up nothing without the city and the state, or without a name with words", async () => {
    const { db, queryRaw } = database([row({ legalName: "ACME CARGAS PESADAS LTDA" })]);
    expect(await findCnpjLocally(db, { name: "Acme Cargas Pesadas" })).toBeNull();
    expect(
      await findCnpjLocally(db, { name: "Acme Cargas Pesadas", city: "São Paulo" }),
    ).toBeNull();
    expect(
      await findCnpjLocally(db, { name: "Acme Cargas", city: "São Paulo", state: "SPP" }),
    ).toBeNull();
    expect(await findCnpjLocally(db, { name: "Ltda", city: "São Paulo", state: "SP" })).toBeNull();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("finds a unique name in the state when the city is not yet known", async () => {
    const { db, queryRaw } = database([row({ legalName: "ACME CARGAS PESADAS LTDA" })]);
    await expect(
      findCnpjLocally(db, { name: "Acme Cargas Pesadas", state: "SP" }),
    ).resolves.toMatchObject({ cnpj: expect.any(String) });
    expect(queryRaw).toHaveBeenCalled();
  });

  it("looks up nothing while the name indexes are not built, since that would read the whole table", async () => {
    const { db, queryRaw } = database([row({ legalName: "ACME CARGAS PESADAS LTDA" })], false);
    expect(await findCnpjLocally(db, place)).toBeNull();
    // Only the question of the indexes was asked.
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("answers nothing when the lookup fails", async () => {
    const queryRaw = vi.fn(async (strings: TemplateStringsArray) => {
      if (strings.join("?").includes("pg_class")) return [{ ready: 2 }];
      throw new Error("db down");
    });
    expect(await findCnpjLocally({ $queryRaw: queryRaw } as never, place)).toBeNull();
  });
});
