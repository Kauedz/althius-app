import { describe, expect, it } from "vitest";
import {
  cnpjCandidatesForPlaces,
  cnpjNameIndexReady,
  resolveCnpjAccountInfo,
  searchCnpjBase,
} from "./cnpj-base.js";

/** The text of a tagged raw query, with the nested fragments written out, so a test can read what would be asked. */
function textOf(strings: ReadonlyArray<string>, values: unknown[]): string {
  return strings
    .map((part, index) => {
      const value = values[index];
      const inner = (value as { strings?: string[]; values?: unknown[] } | undefined)?.strings;
      return `${part}${inner ? textOf(inner, (value as { values: unknown[] }).values) : ""}`;
    })
    .join("");
}

function fakeDb(answer: (text: string) => unknown) {
  const asked: string[] = [];
  const db = {
    $queryRaw: async (strings: ReadonlyArray<string>, ...values: unknown[]) => {
      const text = textOf(strings, values);
      asked.push(text);
      return answer(text);
    },
    $executeRaw: async () => 0,
  };
  return { db: db as never, asked };
}

const lookup = {
  state: "SP",
  cityKey: "sao paulo",
  cnaes: [] as string[],
  anyCnae: true,
  phones: [] as string[],
  namePatterns: ["%translog%"],
  limit: 100,
};

describe("the registry's name indexes", () => {
  it("are ready once both trigram indexes are built and valid", async () => {
    const { db, asked } = fakeDb(() => [{ ready: 2 }]);
    expect(await cnpjNameIndexReady(db)).toBe(true);
    // A ready answer holds: the check is not asked again.
    expect(await cnpjNameIndexReady(db)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("indisvalid");
  });

  it("are not ready with one index missing or still building, and are asked again after a minute", async () => {
    let built = 1;
    const { db, asked } = fakeDb(() => [{ ready: built }]);
    expect(await cnpjNameIndexReady(db, 0)).toBe(false);
    expect(await cnpjNameIndexReady(db, 30_000)).toBe(false);
    expect(asked).toHaveLength(1);
    built = 2;
    expect(await cnpjNameIndexReady(db, 61_000)).toBe(true);
    expect(asked).toHaveLength(2);
  });

  it("are not ready when the check fails", async () => {
    const { db } = fakeDb(() => {
      throw new Error("down");
    });
    expect(await cnpjNameIndexReady(db)).toBe(false);
  });
});

describe("candidates for a place with no activity chosen", () => {
  it("looks the names up in the trade names and the legal names, each on its own, when the names are indexed", async () => {
    const { db, asked } = fakeDb(() => []);
    await cnpjCandidatesForPlaces(db, { ...lookup, nameIndexed: true });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`e."tradeName" ILIKE ANY`);
    expect(asked[0]).toContain(`c."legalName" ILIKE ANY`);
    expect(asked[0]).toContain("UNION");
  });

  it("does not look names up when they are not indexed, since that reads the whole table", async () => {
    const { db, asked } = fakeDb(() => []);
    await cnpjCandidatesForPlaces(db, { ...lookup, phones: ["11999998888"] });
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toContain("ILIKE");
    expect(asked[0]).toContain(`e."phone" = ANY`);
  });

  it("asks nothing when there is neither a phone nor an indexed name", async () => {
    const { db, asked } = fakeDb(() => []);
    expect(await cnpjCandidatesForPlaces(db, lookup)).toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it("splits into UNION branches even when an activity is chosen, avoiding slow cross-table OR scans", async () => {
    const { db, asked } = fakeDb(() => []);
    await cnpjCandidatesForPlaces(db, { ...lookup, cnaes: ["6911701"] });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("UNION");
    expect(asked[0]).toContain(`e."mainCnae" = ANY`);
  });
});

describe("candidates for a long list of names", () => {
  it("asks the names in small chunks, keeps the phones in the first one, and merges the answers without repeats", async () => {
    const { db, asked } = fakeDb(() => [{ cnpj: "11111111000111" }]);
    const namePatterns = Array.from({ length: 30 }, (_, i) => `%empresa${i}%`);
    const found = await cnpjCandidatesForPlaces(db, {
      ...lookup,
      nameIndexed: true,
      phones: ["11999998888"],
      namePatterns,
    });
    expect(asked).toHaveLength(3);
    expect(asked.filter((text) => text.includes(`e."phone" = ANY`))).toHaveLength(1);
    expect(found).toHaveLength(1);
  });

  it("drops a chunk that fails and keeps the others", async () => {
    let call = 0;
    const { db } = fakeDb(() => {
      call += 1;
      if (call === 1) throw new Error("canceling statement due to statement timeout");
      return [{ cnpj: `2222222200011${call}` }];
    });
    const namePatterns = Array.from({ length: 25 }, (_, i) => `%loja${i}%`);
    const found = await cnpjCandidatesForPlaces(db, { ...lookup, nameIndexed: true, namePatterns });
    expect(found).toHaveLength(2);
  });
});

describe("resolveCnpjAccountInfo", () => {
  it("falls back to legalName when tradeName is a placeholder such as *** or SEM NOME", async () => {
    const { db } = fakeDb(() => [
      {
        cnpj: "11222333000181",
        tradeName: "***",
        legalName: "ACME IMPORTADORA DE ALIMENTOS LTDA",
        street: "AV PAULISTA",
        number: "1000",
        district: "BELA VISTA",
        postalCode: "01310100",
        state: "SP",
        cityName: "SAO PAULO",
        emailDomain: "acme.com.br",
      },
    ]);
    const info = await resolveCnpjAccountInfo(db, "11.222.333/0001-81");
    expect(info?.name).toBe("Acme Importadora de Alimentos LTDA");
    expect(info?.legalName).toBe("ACME IMPORTADORA DE ALIMENTOS LTDA");
  });

  it("returns null when both tradeName and legalName are placeholders", async () => {
    const { db } = fakeDb(() => [
      {
        cnpj: "11222333000181",
        tradeName: "SEM NOME",
        legalName: "CNPJ 11222333000181",
        street: null,
        number: null,
        district: null,
        postalCode: null,
        state: "SP",
        cityName: "SAO PAULO",
        emailDomain: null,
      },
    ]);
    expect(await resolveCnpjAccountInfo(db, "11222333000181")).toBeNull();
  });
});

describe("searchCnpjBase hasPhone filter", () => {
  it("filters establishments with a non-empty phone when hasPhone is true", async () => {
    const { db, asked } = fakeDb(() => []);
    await searchCnpjBase(db, {
      cnaes: ["4930202"],
      anyCnae: true,
      state: "SP",
      cityKeys: [],
      excludeCityKeys: [],
      districtKeys: [],
      excludeDistrictKeys: [],
      sizes: [],
      hasPhone: true,
      knownRoots: [],
      limit: 10,
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`e."phone" IS NOT NULL`);
  });
});
