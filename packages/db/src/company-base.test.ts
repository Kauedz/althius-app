import { describe, expect, it } from "vitest";
import {
  cleanLowConfidenceEnrichmentWebsites,
  reconcileEnrichmentSegments,
  reprioritizePendingEnrichments,
  takeEnrichmentBatch,
  truncateCnpjPartners,
  truncatePgfnDebts,
} from "./company-base.js";

function sqlText(strings: TemplateStringsArray, values: unknown[]): string {
  const stringify = (value: unknown): string => {
    if (value && typeof value === "object" && "sql" in value) {
      const raw = value as {
        strings?: readonly string[];
        values?: readonly unknown[];
        sql: string;
      };
      if (Array.isArray(raw.strings) && Array.isArray(raw.values)) {
        return raw.strings.reduce<string>(
          (acc, part, idx) =>
            acc + part + (idx < raw.values!.length ? stringify(raw.values![idx]) : ""),
          "",
        );
      }
      return String(raw.sql);
    }
    return String(value);
  };
  return strings.reduce(
    (sql, part, index) => sql + part + (index < values.length ? stringify(values[index]) : ""),
    "",
  );
}

function recorder(options: { onQuery?: (sql: string) => unknown[]; executeResult?: number } = {}) {
  const statements: string[] = [];
  const queries: string[] = [];
  const runner = {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      statements.push(sqlText(strings, values));
      return options.executeResult ?? 0;
    },
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlText(strings, values);
      queries.push(sql);
      return options.onQuery ? options.onQuery(sql) : [];
    },
  };
  const db = {
    ...runner,
    $transaction: async <T>(fn: (tx: typeof runner) => Promise<T>) => fn(runner),
  };
  return { db: db as never, statements, queries };
}

describe("public dataset clears", () => {
  it("deletes partners in batches instead of TRUNCATE so althius_app can run it", async () => {
    const { db, statements } = recorder();
    await truncateCnpjPartners(db);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/DELETE FROM "cnpj_partners"/);
    expect(statements[0]).not.toMatch(/TRUNCATE/i);
  });

  it("deletes PGFN debts in batches instead of TRUNCATE so althius_app can run it", async () => {
    const { db, statements } = recorder();
    await truncatePgfnDebts(db);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/DELETE FROM "pgfn_debts"/);
    expect(statements[0]).not.toMatch(/TRUNCATE/i);
  });
});

describe("company enrichment queue & weekly segments", () => {
  it("counts and clears only <= 0.45 fallback websites without modifying social columns", async () => {
    const dry = recorder({ onQuery: () => [{ count: 120n }] });
    const dryRes = await cleanLowConfidenceEnrichmentWebsites(dry.db, { dryRun: true });
    expect(dryRes).toEqual({ matched: 120, cleaned: 0 });
    expect(dry.statements).toHaveLength(0);

    const live = recorder({ onQuery: () => [{ count: 120n }], executeResult: 7 });
    const liveRes = await cleanLowConfidenceEnrichmentWebsites(live.db);
    expect(liveRes).toEqual({ matched: 120, cleaned: 7 });
    expect(live.statements[0]).toContain('"website" = NULL');
    expect(live.statements[0]).toContain('"websiteConfidence" <= 0.45');
    expect(live.statements[0]).not.toContain('"instagram" = NULL');
    expect(live.statements[0]).not.toContain('"linkedin" = NULL');
  });

  it("reprioritizes pending rows while leaving priority-1 on-demand rows untouched", async () => {
    const { db, statements } = recorder({ executeResult: 7 });
    const updated = await reprioritizePendingEnrichments(db);
    expect(updated).toBe(7);
    expect(statements[0]).toContain("q.\"status\" = 'pending'");
    expect(statements[0]).toContain('q."priority" > 1');
    expect(statements[0]).toContain('e."emailDomain"');
  });

  it("releases the next weekly segment and enqueues enabled segments with enqueuedAt IS NULL", async () => {
    let enqueueChecks = 0;
    const { db, statements, queries } = recorder({
      executeResult: 7,
      onQuery: (sql) => {
        if (sql.includes('WHERE s."enabled" = true') && sql.includes('s."enabledAt" >')) return [];
        if (sql.includes('UPDATE "enrichment_segments"') && sql.includes('SET "enabled" = true')) {
          return [{ id: "tecnologia" }];
        }
        if (sql.includes('s."enqueuedAt" IS NULL')) {
          enqueueChecks += 1;
          return enqueueChecks === 1 ? [{ id: "tecnologia" }] : [];
        }
        return [];
      },
    });

    const result = await reconcileEnrichmentSegments(db, {
      now: new Date("2026-12-05T12:00:00.000Z"),
    });
    expect(result).toEqual({
      enabledSegment: "tecnologia",
      enqueuedSegments: [{ id: "tecnologia", queued: 7 }],
    });
    expect(queries.some((sql) => sql.includes("pg_advisory_xact_lock"))).toBe(true);
    expect(queries.some((sql) => sql.includes("FOR UPDATE SKIP LOCKED"))).toBe(true);
    expect(statements.some((sql) => sql.includes('INSERT INTO "company_enrichments"'))).toBe(true);
    expect(statements.some((sql) => sql.includes('SET "enqueuedAt" ='))).toBe(true);
  });

  it("includes Receita emailDomain when taking an enrichment batch", async () => {
    const { db, queries } = recorder();
    await takeEnrichmentBatch(db, 4);
    expect(queries[0]).toContain('est."emailDomain"');
  });
});
