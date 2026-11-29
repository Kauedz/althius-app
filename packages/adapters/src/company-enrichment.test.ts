import { describe, expect, it, vi } from "vitest";
import {
  backfillWebsiteSocials,
  brandMatchedEmailDomain,
  brandQueryPhrase,
  canonicalizeEnrichmentUrl,
  cnpjFoundInHtml,
  createCompanyEnrichmentWorker,
  enrichmentQueriesOf,
  extractSocialLinksFromHtml,
  fetchHomepageSocials,
  fieldsFromHits,
  sweepReceitaEmailDomains,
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

describe("enrichmentQueriesOf & brandQueryPhrase", () => {
  it("strips legal suffixes when tradeName is missing and emits 2 adaptive queries", () => {
    expect(
      brandQueryPhrase({
        legalName: "SOLARIS ENGENHARIA E CONSTRUCOES LTDA - EPP",
        tradeName: null,
      }),
    ).toBe("SOLARIS ENGENHARIA E CONSTRUCOES");

    const queries = enrichmentQueriesOf({
      legalName: "AURORA CONTABILIDADE LTDA",
      tradeName: "Aurora",
      cityName: "Curitiba",
      state: "PR",
    });
    expect(queries).toHaveLength(2);
    expect(queries[0]).toBe('"Aurora" Curitiba PR');
    expect(queries[1]).toBe("Aurora instagram Curitiba PR");
  });
});

describe("extractSocialLinksFromHtml & fetchHomepageSocials", () => {
  it("extracts canonical Instagram, Facebook, LinkedIn, confirms CNPJ, and skips builder boilerplate", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {"sameAs": ["https:\\/\\/www.instagram.com\\/wix\\/", "https:\\/\\/www.instagram.com\\/aurora.contabil\\/"]}
          </script>
        </head>
        <body>
          <footer>
            <a href="https://www.facebook.com/sharer.php?u=x">Share</a>
            <a href="https://www.facebook.com/auroracontabil?ref=footer">FB</a>
            <a href="https://www.linkedin.com/in/pessoa-aleatoria/">Pessoa</a>
            <a href="https://www.linkedin.com/company/aurora-contabilidade/">LI</a>
            <p>CNPJ 12.345.678/0001-95</p>
          </footer>
        </body>
      </html>
    `;
    expect(cnpjFoundInHtml(html, "12345678000195")).toBe(true);
    expect(cnpjFoundInHtml(html, "99999999000199")).toBe(false);

    const extracted = extractSocialLinksFromHtml(html, { expectedCnpj: "12345678000195" });
    expect(extracted.cnpjMatched).toBe(true);
    expect(extracted.fields.instagram).toEqual({
      value: "https://www.instagram.com/aurora.contabil",
      source: "website_html",
      confidence: 0.95,
    });
    expect(extracted.fields.facebook).toEqual({
      value: "https://www.facebook.com/auroracontabil",
      source: "website_html",
      confidence: 0.95,
    });
    expect(extracted.fields.linkedin).toEqual({
      value: "https://www.linkedin.com/company/aurora-contabilidade",
      source: "website_html",
      confidence: 0.95,
    });
  });

  it("falls back to http on TLS failure, stops on SSRF refusal, and rejects non-HTML", async () => {
    const seen: string[] = [];
    const ok = await fetchHomepageSocials("https://aurora.example.test", {
      expectedCnpj: "12345678000195",
      fetchPage: async (url) => {
        seen.push(url);
        if (url.startsWith("https://")) throw new Error("TLS handshake failed");
        return {
          url: "http://aurora.example.test/",
          contentType: "text/html; charset=utf-8",
          body: '<a href="https://instagram.com/aurora.oficial">IG</a>',
        };
      },
    });
    expect(seen).toEqual(["https://aurora.example.test", "http://aurora.example.test"]);
    expect(ok?.fields.instagram?.value).toBe("https://www.instagram.com/aurora.oficial");

    const blockedSeen: string[] = [];
    const blocked = await fetchHomepageSocials("https://internal.example.test", {
      fetchPage: async (url) => {
        blockedSeen.push(url);
        throw new Error("URL targets a private or internal host");
      },
    });
    expect(blocked).toBeUndefined();
    expect(blockedSeen).toEqual(["https://internal.example.test"]);

    const pdf = await fetchHomepageSocials("https://aurora.example.test/doc.pdf", {
      fetchPage: async (url) => ({ url, contentType: "application/pdf", body: "%PDF-1.7" }),
    });
    expect(pdf).toBeUndefined();
  });
});

describe("createCompanyEnrichmentWorker", () => {
  it("reconciles weekly segments (throttled hourly), extracts socials from corporate homepage without SearXNG when complete, and falls back to Instagram search when missing", async () => {
    const queryCalls: string[] = [];
    const searchCalls: string[] = [];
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
      fetchPage: async (url) => ({
        url,
        contentType: "text/html",
        body: '<a href="https://instagram.com/aurora.cont">IG</a><p>12.345.678/0001-95</p>',
      }),
      search: async (query) => {
        searchCalls.push(query);
        return [];
      },
    });

    // Tick 1: reconcile fails transiently, corporate homepage supplies website + Instagram -> 0 SearXNG calls!
    const first = await worker.tick();
    expect(first).toEqual({ processed: 1, found: 1 });
    expect(searchCalls).toHaveLength(0);
    expect(queryCalls.filter((sql) => sql.includes('"enrichment_segments"'))).toHaveLength(0);

    // Tick 2 (30s later): retries reconcile immediately after prior failure and succeeds.
    currentMs += 30_000;
    await worker.tick();
    const segmentChecksAfterSecond = queryCalls.filter((sql) =>
      sql.includes('"enrichment_segments"'),
    ).length;
    expect(segmentChecksAfterSecond).toBeGreaterThan(0);

    const saved = executeValues.find((vals) => vals.includes("12345678000195"));
    expect(saved).toContain("https://auroracontabil.test");
    expect(saved).toContain("receita_email_domain");
    expect(saved).toContain(0.98);
    expect(saved).toContain("https://www.instagram.com/aurora.cont");
    expect(saved).toContain("website_html");

    // Tick 3 (30s later): now throttled hourly after succeeding on tick 2.
    currentMs += 30_000;
    await worker.tick();
    const segmentChecksAfterThird = queryCalls.filter((sql) =>
      sql.includes('"enrichment_segments"'),
    ).length;
    expect(segmentChecksAfterThird).toBe(segmentChecksAfterSecond);
  });
});

describe("backfillWebsiteSocials & sweepReceitaEmailDomains", () => {
  it("backfills only missing social fields from company homepages", async () => {
    const writes: unknown[][] = [];
    let pageCalls = 0;
    const prisma = {
      $queryRaw: vi.fn(async () => {
        pageCalls += 1;
        if (pageCalls > 1) return [];
        return [
          {
            cnpj: "12345678000195",
            root: "12345678",
            segment: "contabilidade",
            website: "https://aurora.example.test",
            instagram: null,
            facebook: "https://www.facebook.com/existing",
            linkedin: null,
          },
        ];
      }),
      $executeRaw: vi.fn(async (_s: TemplateStringsArray, ...vals: unknown[]) => {
        writes.push(vals);
        return 1;
      }),
    };

    const stats = await backfillWebsiteSocials({
      prisma: prisma as never,
      concurrency: 2,
      fetchPage: async (url) => ({
        url,
        contentType: "text/html",
        body: '<a href="https://instagram.com/aurora.ofc">IG</a><a href="https://facebook.com/newfb">FB</a>',
      }),
    });

    expect(stats).toMatchObject({
      scanned: 1,
      fetched: 1,
      updated: 1,
      instagramAdded: 1,
      facebookAdded: 0,
      linkedinAdded: 0,
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("https://www.instagram.com/aurora.ofc");
    expect(writes[0]).not.toContain("https://www.facebook.com/newfb");
  });

  it("sweeps Receita email domains once per unique domain, skips shared accountant domains, and honors limitDomains cursor", async () => {
    const fetchedUrls: string[] = [];
    const writes: unknown[][] = [];
    let pageCalls = 0;
    const prisma = {
      $queryRaw: vi.fn(async () => {
        pageCalls += 1;
        if (pageCalls > 1) return [];
        return [
          // Shared accountant domain (>2 roots with maxRootsPerDomain=2): must be skipped
          {
            cnpj: "11111111000101",
            root: "11111111",
            tradeName: "Alfa",
            legalName: "ALFA LTDA",
            emailDomain: "sharedcontabil.example.test",
            headOffice: true,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
          {
            cnpj: "22222222000102",
            root: "22222222",
            tradeName: "Beta",
            legalName: "BETA LTDA",
            emailDomain: "sharedcontabil.example.test",
            headOffice: true,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
          {
            cnpj: "33333333000103",
            root: "33333333",
            tradeName: "Gama",
            legalName: "GAMA LTDA",
            emailDomain: "sharedcontabil.example.test",
            headOffice: true,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
          // Brand-matched domain with 2 branches: fetch ONCE, upsert both
          {
            cnpj: "44444444000104",
            root: "44444444",
            tradeName: "Solaris Engenharia",
            legalName: "SOLARIS ENGENHARIA LTDA",
            emailDomain: "solaris.test",
            headOffice: true,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
          {
            cnpj: "44444444000285",
            root: "44444444",
            tradeName: "Solaris Filial",
            legalName: "SOLARIS ENGENHARIA LTDA",
            emailDomain: "solaris.test",
            headOffice: false,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
          // Second valid domain after limitDomains=1: must NOT be skipped by cursor
          {
            cnpj: "55555555000105",
            root: "55555555",
            tradeName: "Zenith Labs",
            legalName: "ZENITH LABS LTDA",
            emailDomain: "zenithlabs.test",
            headOffice: true,
            alreadyHasWebsite: false,
            alreadyHasInstagram: false,
          },
        ];
      }),
      $executeRaw: vi.fn(async (_s: TemplateStringsArray, ...vals: unknown[]) => {
        writes.push(vals);
        return 1;
      }),
    };

    const stats = await sweepReceitaEmailDomains({
      prisma: prisma as never,
      maxRootsPerDomain: 2,
      limitDomains: 1,
      concurrency: 4,
      fetchPage: async (url) => {
        fetchedUrls.push(url);
        return {
          url,
          contentType: "text/html",
          body: '<a href="https://instagram.com/solaris.eng">IG</a><p>44.444.444/0001-04</p>',
        };
      },
    });

    expect(fetchedUrls).toEqual(["https://solaris.test"]);
    expect(stats).toMatchObject({
      domainsChecked: 1,
      domainsSkippedShared: 1,
      domainsLive: 1,
      companiesUpserted: 2,
      instagramAdded: 2,
      cnpjVerified: 1,
      afterDomain: "solaris.test",
      afterRoot: "44444444",
    });
    expect(writes).toHaveLength(2);
  });
});
