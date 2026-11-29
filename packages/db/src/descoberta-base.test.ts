import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CnpjBaseQuery } from "./cnpj-base.js";
import { buildCnpjBaseWhere } from "./cnpj-base.js";
import {
  countDescoberta,
  decodeSearchCursor,
  encodeSearchCursor,
  mapCountByMunicipality,
  mapPoints,
  resetMapCountsCache,
  searchDescoberta,
} from "./descoberta-base.js";
import type { Prisma } from "./generated/prisma/client.js";

const baseQuery: CnpjBaseQuery = {
  cnaes: [],
  anyCnae: true,
  cityKeys: [],
  cityPlaces: [],
  excludeCityKeys: [],
  districtKeys: [],
  excludeDistrictKeys: [],
  sizes: [],
  headOffice: true,
  legalNatureKind: "privada",
  situations: ["02"],
  knownRoots: [],
  limit: 50,
};

function sqlText(input: unknown, values: unknown[] = []): string {
  if (input && typeof input === "object" && "sql" in input) {
    const sql = input as Prisma.Sql;
    const raw = sql as unknown as { strings?: readonly string[]; values?: readonly unknown[] };
    if (Array.isArray(raw.strings) && Array.isArray(raw.values)) {
      return raw.strings.reduce<string>(
        (acc, part, idx) =>
          acc + part + (idx < raw.values!.length ? sqlText(raw.values![idx]) : ""),
        "",
      );
    }
    return String(sql.sql);
  }
  if (Array.isArray(input)) {
    return input.reduce<string>(
      (acc, part, index) =>
        acc + String(part) + (index < values.length ? sqlText(values[index]) : ""),
      "",
    );
  }
  return String(input);
}

function fakeSearchDb() {
  const queries: string[] = [];
  const runner = {
    $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
      queries.push(sqlText(input, values).trim());
      return [];
    }),
  };
  const db = {
    ...runner,
    $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => fn(runner)),
  };
  return { db, queries };
}

beforeEach(() => {
  resetMapCountsCache();
});

describe("search cursor", () => {
  it("round-trips an opened date and a CNPJ", () => {
    const token = encodeSearchCursor("2020-01-15", "12345678000195");
    expect(decodeSearchCursor(token)).toEqual({ openedAt: "2020-01-15", cnpj: "12345678000195" });
  });

  it("round-trips a missing opened date", () => {
    expect(decodeSearchCursor(encodeSearchCursor(null, "99"))).toEqual({
      openedAt: null,
      cnpj: "99",
    });
  });

  it("rejects a broken token", () => {
    expect(decodeSearchCursor("not-a-cursor")).toBeNull();
  });
});

describe("broad filter query plans", () => {
  it("guards emailDomain LIKE with IS NOT NULL so the partial trigram index matches", () => {
    const { where } = buildCnpjBaseWhere({ ...baseQuery, state: "SP", domainKey: "contab" });
    const sql = sqlText(where);
    expect(sql).toContain('e."emailDomain" IS NOT NULL');
    expect(sql).toContain('lower(e."emailDomain") LIKE');
  });

  it("matches a site or a social profile with a semi-join the planner can size, never a key list", () => {
    const { where } = buildCnpjBaseWhere({
      ...baseQuery,
      hasWebsite: true,
      hasInstagram: true,
    });
    const sql = sqlText(where);
    // A list of keys hides how many match, and a search for a site and an Instagram then took eighteen seconds.
    expect(sql).not.toContain("ANY(ARRAY");
    expect(
      sql.match(/e\."cnpj" IN \(SELECT en\."cnpj" FROM "company_enrichments" en/g),
    ).toHaveLength(2);
  });

  it("splits any-CNAE searches into ordered UNION branches with exact bitmap work_mem", async () => {
    const { db, queries } = fakeSearchDb();
    await searchDescoberta(db as never, {
      ...baseQuery,
      cityPlaces: [{ key: "sao paulo", state: "SP" }],
      cnaes: ["5611201"],
      anyCnae: true,
    });
    expect(queries.some((sql) => sql.includes("work_mem") && sql.includes("64MB"))).toBe(true);
    const searchSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(searchSql).toContain("UNION");
    expect(searchSql).toContain('e."mainCnae" = ANY');
    expect(searchSql).toContain('e."secondaryCnaes" &&');
    expect(searchSql).not.toContain('OR e."secondaryCnaes" &&');
  });

  it("splits domain searches into ordered UNION branches for emailDomain and company_enrichments", async () => {
    const { db, queries } = fakeSearchDb();
    await searchDescoberta(db as never, {
      ...baseQuery,
      state: "SP",
      domainKey: "contab",
    });
    expect(queries.some((sql) => sql.includes("work_mem") && sql.includes("64MB"))).toBe(true);
    const searchSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(searchSql).toContain("UNION");
    expect(searchSql).toContain('e."emailDomain" IS NOT NULL AND lower(e."emailDomain") LIKE');
    expect(searchSql).toContain('FROM "company_enrichments" en');
    expect(searchSql).not.toMatch(
      /lower\(e\."emailDomain"\) LIKE [\s\S]*?\bOR\b[\s\S]*?company_enrichments/,
    );
  });

  it("keeps primary-only CNAE search as a single direct page scan without UNION", async () => {
    const { db, queries } = fakeSearchDb();
    await searchDescoberta(db as never, {
      ...baseQuery,
      state: "SP",
      cnaes: ["5611201"],
      anyCnae: false,
    });
    const searchSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(searchSql).not.toContain("UNION");
    expect(searchSql).toContain('e."mainCnae" = ANY');
  });

  it("aggregates live municipality counts before joining city names and coordinates, without per-row cep_geo", async () => {
    const { db, queries } = fakeSearchDb();
    await mapCountByMunicipality(db as never, {
      ...baseQuery,
      state: "MG",
      sizes: ["epp"],
    });
    const aggSql = queries.find((sql) => sql.includes('FROM "cnpj_establishments" e')) ?? "";
    expect(aggSql).not.toContain('LEFT JOIN "cep_geo"');
    expect(aggSql).toContain('GROUP BY e."state", e."cityCode"');
    expect(aggSql).toContain('JOIN "cnpj_cities" ci ON ci."code" = x."cityCode"');
  });

  it("bounds live municipality counts by municipality centroids in the bbox without joining cep_geo", async () => {
    const { db, queries } = fakeSearchDb();
    await mapCountByMunicipality(
      db as never,
      { ...baseQuery, state: "MG", sizes: ["epp"] },
      { south: -21, west: -45, north: -19, east: -43 },
    );
    const aggSql = queries.find((sql) => sql.includes('FROM "cnpj_establishments" e')) ?? "";
    expect(aggSql).not.toContain('LEFT JOIN "cep_geo"');
    expect(aggSql).toContain('SELECT g."code" FROM "cnpj_city_geo" g');
  });

  it("splits countDescoberta into capped UNION branches with 64MB work_mem for secondary CNAE and domain filters", async () => {
    const { db, queries } = fakeSearchDb();
    await countDescoberta(db as never, {
      ...baseQuery,
      state: "SP",
      domainKey: "contab",
    });
    expect(queries.some((sql) => sql.includes("work_mem") && sql.includes("64MB"))).toBe(true);
    const countSql = queries.find((sql) => sql.includes("SELECT COUNT(*)::bigint AS total")) ?? "";
    expect(countSql).toContain("UNION");
    expect(countSql).toContain('e."emailDomain" IS NOT NULL AND lower(e."emailDomain") LIKE');
    expect(countSql).toContain('FROM "company_enrichments" en');
  });

  it("bypasses the global emailDomain trigram index when the probe confirms a dense fragment like contab", async () => {
    const queries: string[] = [];
    const runner = {
      $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
        const sql = sqlText(input, values).trim();
        queries.push(sql);
        if (sql.includes("SELECT 1 AS dense")) return [{ dense: 1 }];
        return [];
      }),
    };
    const db = {
      ...runner,
      $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => fn(runner)),
    };

    await searchDescoberta(db as never, {
      ...baseQuery,
      state: "SP",
      domainKey: "contab",
    });

    expect(
      queries.some((sql) => sql.includes("SELECT 1 AS dense") && sql.includes("OFFSET 5000")),
    ).toBe(true);
    const searchSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(searchSql).toContain("(lower(e.\"emailDomain\") || '') LIKE");
    expect(searchSql).toContain('FROM "company_enrichments" en');
  });

  it("keeps the emailDomain trigram index when the density probe times out on a rare fragment", async () => {
    const queries: string[] = [];
    const runner = {
      $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
        const sql = sqlText(input, values).trim();
        queries.push(sql);
        if (sql.includes("SELECT 1 AS dense")) {
          throw new Error("canceling statement due to statement timeout");
        }
        return [];
      }),
    };
    const db = {
      ...runner,
      $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => fn(runner)),
    };

    await searchDescoberta(db as never, {
      ...baseQuery,
      state: "SP",
      domainKey: "contabraro",
    });

    const searchSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(searchSql).toContain('e."emailDomain" IS NOT NULL AND lower(e."emailDomain") LIKE');
    expect(searchSql).not.toContain("(lower(e.\"emailDomain\") || '') LIKE");
  });

  it("intersects materialized (cityCode, CNAE) with box geocodes/CEPs then PK-hydrates for zoomed-in CNAE mapPoints", async () => {
    const queries: string[] = [];
    const runner = {
      $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
        const sql = sqlText(input, values).trim();
        queries.push(sql);
        if (sql.includes('SELECT g."cep" FROM "cep_geo"')) {
          return [{ cep: "01310100" }, { cep: "01310200" }];
        }
        if (sql.includes('SELECT g."code" FROM "cnpj_city_geo"')) {
          return [{ code: "7107" }];
        }
        if (sql.includes("WITH cnae_base AS MATERIALIZED")) {
          return [{ cnpj: "12345678000195" }];
        }
        return [];
      }),
    };
    const db = {
      ...runner,
      $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => fn(runner)),
    };

    await mapPoints(
      db as never,
      { ...baseQuery, cnaes: ["5611201"], anyCnae: true },
      { south: -23.565, west: -46.66, north: -23.56, east: -46.655 },
    );

    const keySql = queries.find((sql) => sql.includes("WITH cnae_base AS MATERIALIZED")) ?? "";
    expect(keySql).toContain('e."cityCode" = ANY(');
    expect(keySql).toContain('e."mainCnae" = ANY(');
    expect(keySql).toContain('e."secondaryCnaes" &&');
    expect(keySql).toContain("box_geo AS MATERIALIZED");
    expect(keySql).toContain('FROM "cnpj_geocodes" g');
    expect(keySql).toContain('cb."postalCode" = ANY(');

    const hydrateSql = queries.find((sql) => sql.includes("WITH page AS MATERIALIZED")) ?? "";
    expect(hydrateSql).toContain("SELECT unnest(");
  });
});
