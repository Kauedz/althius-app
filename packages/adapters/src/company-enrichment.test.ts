import { describe, expect, it, vi } from "vitest";
import {
  brandMatchedEmailDomain,
  canonicalizeEnrichmentUrl,
  createCompanyEnrichmentWorker,
  enrichmentQueriesOf,
  fieldsFromHits,
} from "./company-enrichment.js";

describe("canonicalizeEnrichmentUrl", () => {
  it("keeps a company site and drops directories of CNPJ lookup sites", () => {
    expect(
      canonicalizeEnrichmentUrl("https://www.aurora-exemplo.example.test/contato?utm=1", "website"),
    ).toBe("https://www.aurora-exemplo.example.test/contato");
    expect(canonicalizeEnrichmentUrl("https://cnpj.biz/123", "website")).toBeUndefined();
    expect(
      canonicalizeEnrichmentUrl("https://www.solutudo.com.br/empresas/sp", "website"),
    ).toBeUndefined();
    expect(canonicalizeEnrichmentUrl("https://www.oab.org.br/servicos", "website")).toBeUndefined();
    expect(canonicalizeEnrichmentUrl("https://www.instagram.com/aurora.cont/", "instagram")).toBe(
      "https://www.instagram.com/aurora.cont",
    );
    expect(
      canonicalizeEnrichmentUrl("https://www.instagram.com/p/abc/", "instagram"),
    ).toBeUndefined();
    expect(
      canonicalizeEnrichmentUrl("https://www.linkedin.com/company/aurora-cont/", "linkedin"),
    ).toBe("https://www.linkedin.com/company/aurora-cont");
    expect(
      canonicalizeEnrichmentUrl("https://www.facebook.com/auroracontabilidade", "facebook"),
    ).toBe("https://www.facebook.com/auroracontabilidade");
  });
});

describe("fieldsFromHits", () => {
  it("prefers a site that mentions the company and captures verified social pages", () => {
    const fields = fieldsFromHits(
      [
        { url: "https://casadosdados.com.br/aurora", title: "Aurora", snippet: "" },
        {
          url: "https://www.aurora-contabil.example.test/",
          title: "Aurora Contabilidade",
          snippet: "escritório em Curitiba",
        },
        { url: "https://www.instagram.com/aurora.cont/", title: "Instagram" },
        { url: "https://www.linkedin.com/company/aurora-cont", title: "Aurora | LinkedIn" },
      ],
      { legalName: "AURORA CONTABILIDADE LTDA", tradeName: "Aurora" },
    );
    expect(fields.website?.value).toBe("https://www.aurora-contabil.example.test");
    expect(fields.website?.confidence).toBeGreaterThan(0.7);
    expect(fields.instagram?.value).toBe("https://www.instagram.com/aurora.cont");
    expect(fields.linkedin?.value).toBe("https://www.linkedin.com/company/aurora-cont");
  });

  it("never falls back blindly to an unrelated URL or matches generic sector words like contabilidade/ltda", () => {
    const fields = fieldsFromHits(
      [
        {
          url: "https://www.outroescritorio.example.test/",
          title: "Outro Escritório de Contabilidade Ltda",
          snippet: "serviços contábeis e assessoria empresarial",
        },
        {
          url: "https://www.instagram.com/outroescritorio/",
          title: "Outro Escritório Contabilidade",
        },
      ],
      { legalName: "AURORA CONTABILIDADE LTDA", tradeName: "Aurora Contabilidade" },
    );
    expect(fields.website).toBeUndefined();
    expect(fields.instagram).toBeUndefined();
    expect(fields.linkedin).toBeUndefined();
    expect(fields.facebook).toBeUndefined();
  });

  it("rejects generic-only names with short words, news article paths on unrelated hosts, and generic compound email domains", () => {
    const genericOnly = fieldsFromHits(
      [
        {
          url: "https://www.portalcontabil.example.test/",
          title: "Servicos de Contabilidade Ltda",
          snippet: "guia tributario",
        },
      ],
      { legalName: "SERVICOS DE CONTABILIDADE LTDA", tradeName: null },
    );
    expect(genericOnly.website).toBeUndefined();

    const newsArticle = fieldsFromHits(
      [
        {
          url: "https://noticias.example.test/artigo/aurora-boreal-hoje",
          title: "Fenomeno natural no ceu",
          snippet: "observatorio registra luzes no norte",
        },
      ],
      { legalName: "AURORA ENGENHARIA LTDA", tradeName: "Aurora" },
    );
    expect(newsArticle.website).toBeUndefined();

    expect(
      brandMatchedEmailDomain({
        legalName: "SILVA SERVICOS CONTABEIS LTDA",
        emailDomain: "servicoscontabeis.test",
      }),
    ).toBeUndefined();
    expect(
      brandMatchedEmailDomain({
        legalName: "AURORA TECH LTDA",
        emailDomain: "invalid domain.test",
      }),
    ).toBeUndefined();
  });

  it("uses brand-matched corporate emailDomain as verified website but ignores freemail or third-party accountant domains", () => {
    const own = fieldsFromHits([], {
      legalName: "SOLARIS ENGENHARIA LTDA",
      tradeName: "Solaris Engenharia",
      emailDomain: "solarisengenharia.test",
    });
    expect(own.website).toEqual({
      value: "https://solarisengenharia.test",
      source: "receita_email_domain",
      confidence: 0.85,
    });

    const thirdPartyAccountant = fieldsFromHits([], {
      legalName: "PADARIA SOL NASCENTE LTDA",
      tradeName: "Padaria Sol Nascente",
      emailDomain: "contabilidadebeta.test",
    });
    expect(thirdPartyAccountant.website).toBeUndefined();

    expect(
      brandMatchedEmailDomain({
        legalName: "AURORA TECH LTDA",
        emailDomain: "gmail.com",
      }),
    ).toBeUndefined();
    expect(
      brandMatchedEmailDomain({
        legalName: "AURORA ADVOCACIA LTDA",
        emailDomain: "aurora.adv.br",
      }),
    ).toBe("aurora.adv.br");
  });
});

describe("enrichmentQueriesOf", () => {
  it("builds short queries including dedicated Instagram and LinkedIn lookups", () => {
    const queries = enrichmentQueriesOf({
      legalName: "AURORA CONTABILIDADE LTDA",
      tradeName: "Aurora",
      cityName: "Curitiba",
      state: "PR",
    });
    expect(queries[0]).toContain("Aurora");
    expect(queries.some((query) => query.includes("instagram"))).toBe(true);
    expect(queries.some((query) => query.includes("linkedin"))).toBe(true);
    expect(queries.length).toBeLessThanOrEqual(4);
  });
});

describe("createCompanyEnrichmentWorker", () => {
  it("reconciles weekly segments (throttled hourly), retries after errors, and saves verified Instagram + corporate emailDomain website", async () => {
    const queryCalls: string[] = [];
    const executeValues: unknown[][] = [];
    let failNextSegmentTx = true;
    const runner = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join(" ");
        queryCalls.push(sql);
        if (sql.includes("WITH next AS")) {
          return [
            {
              cnpj: "12345678000195",
              root: "12345678",
              segment: "contabilidade",
              legalName: "AURORA CONTABILIDADE LTDA",
              tradeName: "Aurora Contabilidade",
              emailDomain: "auroracontabil.test",
              cityName: "Curitiba",
              state: "PR",
            },
          ];
        }
        return [];
      }),
      $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        executeValues.push(values);
        return 1;
      }),
    };
    const prisma = {
      ...runner,
      $transaction: vi.fn(async (fn: (tx: typeof runner) => Promise<unknown>) => {
        if (failNextSegmentTx) {
          failNextSegmentTx = false;
          throw new Error("transient db timeout");
        }
        return fn(runner);
      }),
    };

    let currentMs = Date.parse("2026-12-05T12:00:00.000Z");
    const worker = createCompanyEnrichmentWorker({
      prisma: prisma as never,
      gapMs: 0,
      batchSize: 1,
      now: () => new Date(currentMs),
      search: async (query) =>
        query.includes("instagram")
          ? [{ url: "https://www.instagram.com/aurora.cont/", title: "Aurora Contabilidade" }]
          : [],
    });

    // Tick 1: reconcile fails transiently, batch still runs, and throttle is NOT stamped.
    const first = await worker.tick();
    expect(first).toEqual({ processed: 1, found: 1 });
    expect(queryCalls.filter((sql) => sql.includes('"enrichment_segments"'))).toHaveLength(0);

    // Tick 2 (30s later): retries reconcile immediately after prior failure and succeeds.
    currentMs += 30_000;
    await worker.tick();
    const segmentChecksAfterSecond = queryCalls.filter((sql) =>
      sql.includes('"enrichment_segments"'),
    ).length;
    expect(segmentChecksAfterSecond).toBeGreaterThan(0);

    // Saved row includes verified corporate emailDomain website + verified Instagram.
    const saved = executeValues.find((vals) => vals.includes("12345678000195"));
    expect(saved).toContain("https://auroracontabil.test");
    expect(saved).toContain("receita_email_domain");
    expect(saved).toContain("https://www.instagram.com/aurora.cont");

    // Tick 3 (30s later): now throttled hourly after succeeding on tick 2.
    currentMs += 30_000;
    await worker.tick();
    const segmentChecksAfterThird = queryCalls.filter((sql) =>
      sql.includes('"enrichment_segments"'),
    ).length;
    expect(segmentChecksAfterThird).toBe(segmentChecksAfterSecond);
  });
});
