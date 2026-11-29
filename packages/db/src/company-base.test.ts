import { describe, expect, it } from "vitest";
import {
  cleanLowConfidenceEnrichmentWebsites,
  enqueueMissingEnrichments,
  listEnrichmentsMissingSocials,
  listEstablishmentsByEmailDomain,
  reconcileEnrichmentSegments,
  reprioritizePendingEnrichments,
  takeEnrichmentBatch,
  truncateCnpjPartners,
  truncatePgfnDebts,
  upsertCompanyWebSignals,
  upsertDiscoveredEnrichment,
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

  it("queues non-MEI head offices of any CNAE after the cnpj cursor and never updates existing rows", async () => {
    const { db, queries } = recorder({
      onQuery: () => [
        { scanned: 100n, queued: 80n, lastCnpj: "00000000000200", lastOpenedAt: null },
      ],
    });
    const res = await enqueueMissingEnrichments(db, {
      limit: 100,
      after: { cnpj: "00000000000100" },
    });
    expect(res).toEqual({ scanned: 100, queued: 80, next: { cnpj: "00000000000200" } });
    expect(queries[0]).toContain("'all'");
    expect(queries[0]).toContain("::integer");
    expect(queries[0]).toContain('COALESCE(c."mei", false) = false');
    expect(queries[0]).toContain('ON CONFLICT ("cnpj") DO NOTHING');
    expect(queries[0]).not.toContain("mainCnae");
    expect(queries[0]).not.toContain("DO UPDATE");
  });

  it("walks only recent establishments in (openedAt, cnpj) order for the monthly top-up and ends on a short page", async () => {
    const { db, queries } = recorder({
      onQuery: () => [
        { scanned: 5n, queued: 5n, lastCnpj: "00000000000300", lastOpenedAt: "2026-11-20" },
      ],
    });
    const res = await enqueueMissingEnrichments(db, { limit: 100, openedSince: "2026-10-15" });
    expect(res.next).toBeNull();
    expect(queries[0]).toContain('s."openedAt" >= 2026-10-15');
    expect(queries[0]).toContain('ORDER BY s."openedAt" ASC, s."cnpj" ASC');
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

  it("includes Receita emailDomain and splits stale/pending CTEs for partial indexes", async () => {
    const { db, queries } = recorder();
    await takeEnrichmentBatch(db, 4);
    expect(queries[0]).toContain('est."emailDomain"');
    expect(queries[0]).toContain("e.\"status\" = 'pending'");
    expect(queries[0]).toContain("e.\"status\" = 'running'");
    expect(queries[0]).not.toContain("IN ('pending', 'running')");
  });

  it("pages companies missing socials in cnpj keyset order", async () => {
    const { db, queries } = recorder();
    await listEnrichmentsMissingSocials(db, { afterCnpj: "12345678000195", limit: 50 });
    expect(queries[0]).toContain('"website" IS NOT NULL');
    expect(queries[0]).toContain('"instagram" IS NULL');
    expect(queries[0]).toContain('ORDER BY "cnpj" ASC');
  });

  it("walks corporate email domains using the (emailDomain, root) tuple cursor", async () => {
    const { db, queries } = recorder();
    await listEstablishmentsByEmailDomain(db, {
      afterDomain: "aurora.test",
      afterRoot: "12345678",
      limit: 200,
    });
    expect(queries[0]).toContain('est."emailDomain" IS NOT NULL');
    expect(queries[0]).toContain('(est."emailDomain", est."root") >');
    expect(queries[0]).toContain('ORDER BY est."emailDomain" ASC, est."root" ASC');
  });

  it("skips empty upserts and uses non-destructive COALESCE updates when saving discovered rows", async () => {
    const empty = recorder();
    const skipped = await upsertDiscoveredEnrichment(empty.db, {
      cnpj: "12345678000195",
      root: "12345678",
      segment: "receita_email_domain",
    });
    expect(skipped).toBe(0);
    expect(empty.statements).toHaveLength(0);

    const live = recorder({ executeResult: 1 });
    const saved = await upsertDiscoveredEnrichment(live.db, {
      cnpj: "12345678000195",
      root: "12345678",
      segment: "receita_email_domain",
      website: { value: "https://aurora.test", source: "receita_email_domain", confidence: 0.9 },
      instagram: {
        value: "https://www.instagram.com/aurora.ofc",
        source: "website_html",
        confidence: 0.9,
      },
    });
    expect(saved).toBe(1);
    expect(live.statements[0]).toContain('ON CONFLICT ("cnpj") DO UPDATE SET');
    expect(live.statements[0]).toContain(
      'COALESCE("company_enrichments"."website", EXCLUDED."website")',
    );
    expect(live.statements[0]).toContain(
      'COALESCE("company_enrichments"."instagram", EXCLUDED."instagram")',
    );
  });

  it("batch-upserts company_web_signals and preserves existing techs when incoming array is empty", async () => {
    const empty = recorder();
    expect(await upsertCompanyWebSignals(empty.db, [])).toBe(0);
    expect(empty.statements).toHaveLength(0);

    const live = recorder({ executeResult: 2 });
    const count = await upsertCompanyWebSignals(live.db, [
      {
        cnpj: "11222333000181",
        domain: "solaris.example.test",
        trafficBand: "top100k",
        trafficRank: 42_000,
        techs: ["shopify", "gtm"],
      },
      {
        cnpj: "12345678000195",
        domain: "aurora.example.test",
        trafficBand: "unranked",
      },
    ]);
    expect(count).toBe(2);
    expect(live.statements[0]).toContain('INSERT INTO "company_web_signals"');
    expect(live.statements[0]).toContain('ON CONFLICT ("cnpj") DO UPDATE SET');
    expect(live.statements[0]).toContain('WHEN cardinality(EXCLUDED."techs") > 0');
  });
});
