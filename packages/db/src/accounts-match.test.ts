import { describe, expect, it } from "vitest";
import { isConfidentCompanyMatch } from "./accounts.js";

const acme = {
  name: "Acme Cargas",
  domain: "acmecargas.com.br",
  legalIdentifier: null,
  location: { city: "Campinas", state: "SP" },
  registryData: { legalName: "ACME CARGAS E LOGISTICA LTDA", tradeName: "Acme Cargas" },
};

describe("which company a found record belongs to", () => {
  it("trusts a CNPJ that equals the account's, and refuses one that does not", () => {
    const withCnpj = { ...acme, legalIdentifier: "11222333000181" };
    expect(isConfidentCompanyMatch(withCnpj, { cnpj: "11.222.333/0001-81" })).toBe(true);
    expect(isConfidentCompanyMatch(withCnpj, { cnpj: "11444777000161", name: "Acme Cargas" })).toBe(
      false,
    );
  });

  it("decides by site: the same site is the same company, another site is not", () => {
    expect(isConfidentCompanyMatch(acme, { domain: "https://www.acmecargas.com.br/x" })).toBe(true);
    expect(isConfidentCompanyMatch(acme, { domain: "acmecargas-recife.com.br" })).toBe(false);
  });

  it("separates two homonyms by state and by city", () => {
    const homonym = { name: "Acme Cargas", legalName: "ACME CARGAS LTDA" };
    // Same name, another state.
    expect(isConfidentCompanyMatch(acme, { ...homonym, city: "Recife", state: "PE" })).toBe(false);
    // Same name, same state, another city: still another company.
    expect(isConfidentCompanyMatch(acme, { ...homonym, city: "Santos", state: "SP" })).toBe(false);
    // Same name, same city.
    expect(isConfidentCompanyMatch(acme, { ...homonym, city: "campinas", state: "sp" })).toBe(true);
  });

  it("takes a city written with other accents or case as the same city", () => {
    const sp = { ...acme, location: { city: "São Paulo", state: "SP" } };
    expect(
      isConfidentCompanyMatch(sp, { name: "Acme Cargas", city: "SAO PAULO", state: "SP" }),
    ).toBe(true);
  });

  it("does not take a name that only shares a word with the account unless the place backs it", () => {
    const other = { name: "Acme Logistica Sul", legalName: "ACME LOGISTICA SUL LTDA" };
    // No place on the record: a guess, so no.
    expect(isConfidentCompanyMatch({ ...acme, domain: null }, other)).toBe(false);
    // The same state backs the guess.
    expect(isConfidentCompanyMatch({ ...acme, domain: null }, { ...other, state: "SP" })).toBe(
      true,
    );
    // Another state does not.
    expect(isConfidentCompanyMatch({ ...acme, domain: null }, { ...other, state: "RJ" })).toBe(
      false,
    );
  });

  it("takes the same legal name whole, even with no place on the record", () => {
    expect(
      isConfidentCompanyMatch(
        { ...acme, domain: null },
        { legalName: "Acme Cargas e Logistica Ltda", cnpj: "11222333000181" },
      ),
    ).toBe(true);
  });

  it("takes facts handed over about this account with no name, unless they contradict it", () => {
    expect(isConfidentCompanyMatch(acme, { cnpj: "11222333000181", state: "SP" })).toBe(true);
    expect(isConfidentCompanyMatch(acme, { cnpj: "11222333000181", state: "RJ" })).toBe(false);
    expect(isConfidentCompanyMatch(acme, { cnpj: "11222333000181", domain: "outra.com.br" })).toBe(
      false,
    );
  });

  it("refuses an unrelated company that merely has a CNPJ", () => {
    expect(
      isConfidentCompanyMatch(
        { ...acme, domain: null, location: null },
        { cnpj: "11222333000181", name: "Padaria do Zé", legalName: "JOSE PADARIA ME" },
      ),
    ).toBe(false);
  });
});
