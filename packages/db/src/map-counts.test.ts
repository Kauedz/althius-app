import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CnpjBaseQuery } from "./cnpj-base.js";
import {
  mapCnaeCountColumn,
  mapCountByGrid,
  mapCountByMunicipality,
  mapCountByState,
  mapCountColumn,
  pruneStaleCnpjGeocodes,
  refreshCnpjMapCnaeCounts,
  refreshCnpjMapCounts,
  resetMapCountsCache,
} from "./descoberta-base.js";
import type { Prisma } from "./generated/prisma/client.js";

const base: CnpjBaseQuery = {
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
  limit: 500,
};

const text = (sql: { sql: string } | null) => sql?.sql ?? null;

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

function fakeMapDb(options: {
  loadedCnaeStates?: string[];
  allCnaeStatesLoaded?: boolean;
  states?: string[];
  boxCeps?: string[];
}) {
  const queries: string[] = [];
  const executes: string[] = [];
  let inTx = false;
  let txCount = 0;

  const makeRunner = () => ({
    $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
      const sql = sqlText(input, values).trim();
      queries.push(`${inTx ? "[tx] " : ""}${sql}`);
      if (sql.includes('SELECT DISTINCT "state" FROM "cnpj_map_cnae_counts"')) {
        return (options.loadedCnaeStates ?? []).map((state) => ({ state }));
      }
      if (sql.includes('FROM "cnpj_city_geo"') && sql.includes("AS ready")) {
        return [{ ready: options.allCnaeStatesLoaded ?? false }];
      }
      if (sql.includes('FROM "cnpj_map_counts"') && sql.includes("AS ready")) {
        return [{ ready: true }];
      }
      if (sql.includes('SELECT DISTINCT "state" FROM "cnpj_establishments"')) {
        return (options.states ?? ["RJ", "SP"]).map((state) => ({ state }));
      }
      if (sql.includes('SELECT g."cep" FROM "cep_geo"')) {
        return (options.boxCeps ?? ["01310100", "01310200"]).map((cep) => ({ cep }));
      }
      return [];
    }),
    $executeRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
      const sql = sqlText(input, values).trim();
      executes.push(`${inTx ? "[tx] " : ""}${sql}`);
      return 12;
    }),
  });

  const runner = makeRunner();
  const db = {
    ...runner,
    $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => {
      txCount += 1;
      inTx = true;
      try {
        return await fn(runner);
      } finally {
        inTx = false;
      }
    }),
  };

  return { db, queries, executes, getTxCount: () => txCount };
}

beforeEach(() => {
  resetMapCountsCache();
});

describe("map counts", () => {
  it("reads the precomputed column for the default filters", () => {
    expect(text(mapCountColumn(base))).toBe('m."nHqPriv"');
    expect(text(mapCountColumn({ ...base, headOffice: undefined }))).toBe('m."nPriv"');
    expect(text(mapCountColumn({ ...base, legalNatureKind: undefined }))).toBe('m."nHq"');
    expect(text(mapCountColumn({ ...base, headOffice: false }))).toBe('(m."nPriv" - m."nHqPriv")');
    expect(text(mapCountColumn({ ...base, states: ["SP"] }))).toBe('m."nHqPriv"');
  });

  it("leaves any other filter to the live registry", () => {
    expect(mapCountColumn({ ...base, cnaes: ["5611201"] })).toBeNull();
    expect(mapCountColumn({ ...base, sizes: ["me"] })).toBeNull();
    expect(mapCountColumn({ ...base, hasPhone: true })).toBeNull();
    expect(mapCountColumn({ ...base, legalNatureKind: "publica" })).toBeNull();
  });

  it("picks the precomputed CNAE count column for primary and any-CNAE map queries", () => {
    const withCnae = { ...base, cnaes: ["5611201"] };
    expect(text(mapCnaeCountColumn(withCnae))).toBe('m."nAnyHqPriv"');
    expect(text(mapCnaeCountColumn({ ...withCnae, headOffice: undefined }))).toBe('m."nAnyPriv"');
    expect(text(mapCnaeCountColumn({ ...withCnae, legalNatureKind: undefined }))).toBe(
      'm."nAnyHq"',
    );
    expect(text(mapCnaeCountColumn({ ...withCnae, headOffice: false }))).toBe(
      '(m."nAnyPriv" - m."nAnyHqPriv")',
    );
    expect(text(mapCnaeCountColumn({ ...withCnae, anyCnae: false }))).toBe('m."nMainHqPriv"');
    expect(text(mapCnaeCountColumn({ ...withCnae, anyCnae: false, headOffice: undefined }))).toBe(
      'm."nMainPriv"',
    );
    expect(
      text(mapCnaeCountColumn({ ...withCnae, anyCnae: false, legalNatureKind: undefined })),
    ).toBe('m."nMainHq"');
    expect(text(mapCnaeCountColumn({ ...withCnae, anyCnae: false, headOffice: false }))).toBe(
      '(m."nMainPriv" - m."nMainHqPriv")',
    );
    expect(text(mapCnaeCountColumn({ ...withCnae, states: ["SP", "RJ"] }))).toBe('m."nAnyHqPriv"');
  });

  it("returns null for CNAE precomputed counts when no CNAE or an unsupported filter is present", () => {
    expect(mapCnaeCountColumn(base)).toBeNull();
    expect(mapCnaeCountColumn({ ...base, cnaes: ["5611201"], sizes: ["epp"] })).toBeNull();
    expect(mapCnaeCountColumn({ ...base, cnaes: ["5611201"], cityKeys: ["sao paulo"] })).toBeNull();
    expect(mapCnaeCountColumn({ ...base, cnaes: ["5611201"], hasPhone: true })).toBeNull();
    expect(
      mapCnaeCountColumn({ ...base, cnaes: ["5611201"], legalNatureKind: "publica" }),
    ).toBeNull();
  });

  it("serves UF, municipality and wide grid map aggregates from cnpj_map_cnae_counts when the requested states are loaded", async () => {
    const { db, queries } = fakeMapDb({ loadedCnaeStates: ["SP"], allCnaeStatesLoaded: false });
    const cnaeQuery = { ...base, cnaes: ["5611201"], anyCnae: true, states: ["SP"] };
    const wideBbox = { south: -25, west: -53, north: -19.5, east: -44 };

    await mapCountByState(db as never, cnaeQuery);
    await mapCountByMunicipality(db as never, cnaeQuery, wideBbox);
    await mapCountByGrid(db as never, { ...cnaeQuery, anyCnae: false }, wideBbox, 0.25);

    const dataQueries = queries.filter(
      (sql) =>
        !sql.includes("set_config") &&
        !sql.includes("AS ready") &&
        !sql.includes('SELECT DISTINCT "state" FROM "cnpj_map_cnae_counts"'),
    );
    expect(dataQueries).toHaveLength(3);
    expect(dataQueries[0]).toContain('FROM "cnpj_map_cnae_counts" m');
    expect(dataQueries[0]).toContain('m."nAnyHqPriv"');
    expect(dataQueries[1]).toContain('FROM "cnpj_map_cnae_counts" m');
    expect(dataQueries[1]).toContain('m."nAnyHqPriv"');
    expect(dataQueries[2]).toContain('FROM "cnpj_map_cnae_counts" m');
    expect(dataQueries[2]).toContain('m."nMainHqPriv"');
  });

  it("falls back to live cnpj_establishments for unloaded states or Brazil-wide view during a partial state load", async () => {
    const { db, queries } = fakeMapDb({ loadedCnaeStates: ["SP"], allCnaeStatesLoaded: false });

    // Unloaded state MG must not read zeros from cnpj_map_cnae_counts.
    await mapCountByState(db as never, { ...base, cnaes: ["5611201"], states: ["MG"] });
    // Brazil-wide query must also fall back while only SP is populated.
    await mapCountByState(db as never, { ...base, cnaes: ["5611201"] });

    const dataQueries = queries.filter(
      (sql) =>
        !sql.includes("set_config") &&
        !sql.includes("AS ready") &&
        !sql.includes('SELECT DISTINCT "state" FROM "cnpj_map_cnae_counts"'),
    );
    expect(dataQueries).toHaveLength(2);
    expect(dataQueries[0]).toContain('FROM "cnpj_establishments" e');
    expect(dataQueries[1]).toContain('FROM "cnpj_establishments" e');
  });

  it("uses CEP-level live grid cells for zoomed-in urban CNAE grid views instead of collapsing a city to one centroid", async () => {
    const { db, queries } = fakeMapDb({ loadedCnaeStates: ["SP"], allCnaeStatesLoaded: true });
    const urbanBbox = { south: -23.62, west: -46.72, north: -23.52, east: -46.6 };

    await mapCountByGrid(
      db as never,
      { ...base, cnaes: ["5611201"], states: ["SP"] },
      urbanBbox,
      0.02,
    );

    const gridSql = queries.find((sql) => sql.includes("FLOOR(")) ?? "";
    expect(gridSql).toContain('FROM "cnpj_establishments" e');
    expect(gridSql).toContain('e."postalCode" = ANY(');
    expect(gridSql).not.toContain('FROM "cnpj_map_cnae_counts"');
  });

  it("switches dense urban CNAE grid views (> 2,000 CEPs) to the cityCode + CNAE index path", async () => {
    const manyCeps = Array.from({ length: 2_001 }, (_, i) => String(1000000 + i).padStart(8, "0"));
    const queries: string[] = [];
    const runner = {
      $queryRaw: vi.fn(async (input: unknown, ...values: unknown[]) => {
        const sql = sqlText(input, values).trim();
        queries.push(sql);
        if (sql.includes('SELECT g."cep" FROM "cep_geo"')) {
          return manyCeps.map((cep) => ({ cep }));
        }
        if (sql.includes('SELECT g."code" FROM "cnpj_city_geo"')) {
          return [{ code: "7107" }];
        }
        return [];
      }),
    };
    const db = {
      ...runner,
      $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => fn(runner)),
    };

    await mapCountByGrid(
      db as never,
      { ...base, cnaes: ["5611201"], anyCnae: false, states: ["SP"] },
      { south: -23.66, west: -46.75, north: -23.46, east: -46.55 },
      0.02,
    );

    const gridSql = queries.find((sql) => sql.includes("WITH matched AS MATERIALIZED")) ?? "";
    expect(gridSql).toContain("WITH matched AS MATERIALIZED");
    expect(gridSql).toContain('e."cityCode" = ANY(');
    expect(gridSql).toContain('e."mainCnae" = ANY(');
    expect(gridSql).toContain('JOIN "cep_geo" cep ON cep."cep" = m."postalCode"');
    expect(gridSql).not.toContain('e."postalCode" = ANY(');
  });

  it("rebuilds cnpj_map_cnae_counts one state at a time in transactions without TRUNCATE", async () => {
    const { db, queries, executes, getTxCount } = fakeMapDb({
      loadedCnaeStates: ["RJ", "SP"],
      allCnaeStatesLoaded: true,
      states: ["RJ", "SP"],
    });
    const logs: string[] = [];

    const result = await refreshCnpjMapCnaeCounts(db as never, {
      log: (message) => logs.push(message),
    });

    expect(result).toEqual({ states: 2, rows: 24 });
    expect(getTxCount()).toBe(2);
    expect(executes.every((sql) => !/TRUNCATE/i.test(sql))).toBe(true);
    expect(
      executes.filter((sql) => sql.includes('DELETE FROM "cnpj_map_cnae_counts" WHERE "state"')),
    ).toHaveLength(2);
    expect(
      executes.filter((sql) => sql.includes('INSERT INTO "cnpj_map_cnae_counts"')),
    ).toHaveLength(2);
    expect(executes.some((sql) => sql.includes('unnest(b."secondaryCnaes")'))).toBe(true);
    expect(queries.some((sql) => sql.includes("max_parallel_workers_per_gather"))).toBe(true);
    expect(logs).toHaveLength(2);
  });

  it("scopes refreshCnpjMapCnaeCounts to requested states without pruning other states", async () => {
    const { db, executes, getTxCount } = fakeMapDb({ loadedCnaeStates: ["SP"] });

    const result = await refreshCnpjMapCnaeCounts(db as never, { states: ["sp", "SP"] });

    expect(result).toEqual({ states: 1, rows: 12 });
    expect(getTxCount()).toBe(1);
    expect(executes.some((sql) => sql.includes('NOT ("state" = ANY'))).toBe(false);
  });

  it("rebuilds cnpj_map_counts inside one atomic transaction without TRUNCATE", async () => {
    const { db, queries, executes, getTxCount } = fakeMapDb({ loadedCnaeStates: [] });

    const rows = await refreshCnpjMapCounts(db as never);

    expect(rows).toBe(12);
    expect(getTxCount()).toBe(1);
    expect(executes).toHaveLength(2);
    expect(executes[0]).toContain('[tx] DELETE FROM "cnpj_map_counts"');
    expect(executes[1]).toContain('[tx] INSERT INTO "cnpj_map_counts"');
    expect(executes.every((sql) => !/TRUNCATE/i.test(sql))).toBe(true);
    expect(queries.some((sql) => sql.includes("max_parallel_workers_per_gather"))).toBe(true);
  });

  it("prunes stale geocodes for establishments removed from the monthly base", async () => {
    const { db, executes } = fakeMapDb({});

    const deleted = await pruneStaleCnpjGeocodes(db as never);

    expect(deleted).toBe(12);
    expect(executes).toHaveLength(1);
    expect(executes[0]).toContain('DELETE FROM "cnpj_geocodes" g');
    expect(executes[0]).toContain('NOT EXISTS (SELECT 1 FROM "cnpj_establishments" e');
  });
});
