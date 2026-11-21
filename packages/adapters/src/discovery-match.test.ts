import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { ScrapedCompanyItem } from "./discovery-actor-mappers.js";
import { computeMatchAffinity, matchDiscoveryCompanies } from "./discovery-match.js";
import { DomainOwnerClient, lookupByEmailDomain } from "./domain-owner.js";
import { extractCnpjsFromWebsite } from "./site-cnpj.js";

const row = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "13284396000198",
  root: "13284396",
  headOffice: true,
  tradeName: "VIASOFT",
  openedAt: "2011-01-01",
  mainCnae: "6201501",
  secondaryCnaes: [],
  state: "PR",
  cityCode: "7667",
  street: "RUA TESTE",
  number: "100",
  complement: null,
  district: "CENTRO",
  districtKey: "centro",
  postalCode: "85501000",
  phone: "4632200000",
  emailDomain: "viasoft.com.br",
  cityName: "PATO BRANCO",
  legalName: "VMS SOLUCOES LTDA",
  size: "03",
  capital: 100_000,
  simples: false,
  mei: false,
  ...patch,
});

const scraped = (patch: Partial<ScrapedCompanyItem>): ScrapedCompanyItem => ({
  name: "Viasoft Construshow",
  advertiserKey: "p1",
  domain: "viasoft.com.br",
  domainOrigin: "scraped",
  country: "BR",
  evidence: { typeId: "anuncios-meta", phrase: "ERP", source: "anuncios" },
  ...patch,
});

function mockPrisma(rows: CnpjBaseResult[]) {
  return {
    $queryRaw: vi.fn(async (strings: ReadonlyArray<string>, ...values: unknown[]) => {
      const sql = strings.join(" ");
      if (sql.includes("indisvalid")) return [{ ready: 2 }];
      if (sql.includes('SELECT DISTINCT "root"')) {
        const wanted = String(values[0] ?? "");
        const roots = rows.filter((r) => r.emailDomain === wanted).map((r) => r.root);
        return [...new Set(roots)].map((r) => ({ root: r }));
      }
      if (sql.includes('e."root" = ANY')) {
        const roots = (values.flat() as string[]).filter(
          (x) => typeof x === "string" && x.length === 8,
        );
        return rows.filter((r) => roots.includes(r.root));
      }
      if (sql.includes('e."cnpj" = ANY')) {
        const cnpjs = values.flat().filter((x) => typeof x === "string" && x.length === 14);
        return rows.filter((r) => cnpjs.includes(r.cnpj));
      }
      return rows;
    }),
    $executeRaw: vi.fn(async () => 0),
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
}

describe("site-cnpj (Layer C)", () => {
  it("extracts footer and privacy page CNPJs and filters payment gateway CNPJs", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.endsWith("/")) {
        return `<html><footer>Processado por Mercado Pago CNPJ 10.573.521/0001-91 · Central 34.002.229/0001-87 · Parceiro 19.112.633/0001-10</footer></html>`;
      }
      return null;
    });
    const res = await extractCnpjsFromWebsite("centraldosbeneficios.com.br", {
      fetchHtml,
      companyName: "Central dos Benefícios",
    });
    expect(res.cnpjs).toEqual(["34002229000187", "19112633000110"]);
  });

  it("checks /contato and /politica-de-privacidade when home has no CNPJ", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.endsWith("/politica-de-privacidade")) {
        return `<p>PROJETUS TECNOLOGIA CNPJ 06.376.436/0001-66</p>`;
      }
      return `<p>Calima ERP</p>`;
    });
    const res = await extractCnpjsFromWebsite("calima.com.br", { fetchHtml });
    expect(res.cnpjs).toEqual(["06376436000166"]);
  });
});

describe("domain-owner (Layer A & Layer B)", () => {
  it("keeps RDAP disabled by default and blocks for 1h on 403/429 when enabled", async () => {
    const disabled = new DomainOwnerClient();
    const resDisabled = await disabled.lookupRdap({}, "viasoft.com.br");
    expect(resDisabled.status).toBe("disabled");

    let clock = 10_000;
    const fetcher = vi.fn(async () => new Response("", { status: 403 }));
    const enabled = new DomainOwnerClient({
      rdapEnabled: true,
      fetcher: fetcher as never,
      minIntervalMs: 0,
      now: () => clock,
      sleep: async () => {},
    });
    const first = await enabled.lookupRdap({}, "viasoft.com.br");
    expect(first.status).toBe("rate_limited");
    clock += 60_000;
    const second = await enabled.lookupRdap({}, "totvs.com.br");
    expect(second.status).toBe("rate_limited");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("ignores email domains shared across > 3 roots (accountants)", async () => {
    const sharedRows = ["11111111", "22222222", "33333333", "44444444"].map((root) =>
      row({ cnpj: `${root}000100`, root, emailDomain: "contabilidade.example" }),
    );
    const prisma = mockPrisma(sharedRows);
    const res = await lookupByEmailDomain(prisma as never, "contabilidade.example");
    expect(res.roots).toEqual([]);
    expect(res.rows).toEqual([]);
  });
});

describe("matchDiscoveryCompanies (Layered A-E)", () => {
  it("skips the site footer once the deadline passed, so a search out of time still answers", async () => {
    const prisma = mockPrisma([]);
    const fetchHtml = vi.fn(async () => "19.112.633/0001-10");
    await matchDiscoveryCompanies({
      prisma: prisma as never,
      criteria: { country: "BR", signal: "abertura-de-vagas" },
      items: [scraped({ name: "Central dos Benefícios", domain: "centraldosbeneficios.com.br" })],
      fetchHtml,
      deadlineAt: Date.now() - 1,
    });
    expect(fetchHtml).not.toHaveBeenCalled();
  });

  it("resolves high confidence with multi-CNPJ footer tie-breaking and +6 agreement boost", async () => {
    const rows = [
      row({
        cnpj: "19112633000110",
        root: "19112633",
        tradeName: "OUTRA PARCEIRA",
        legalName: "PARCEIRA SERVICOS LTDA",
        emailDomain: null,
      }),
      row({
        cnpj: "34002229000187",
        root: "34002229",
        tradeName: "PROAGIR BENEFICIOS",
        legalName: "CENTRAL CLUBE DE SEGUROS",
        emailDomain: "centraldosbeneficios.com.br",
      }),
    ];
    const prisma = mockPrisma(rows);
    const fetchHtml = vi.fn(async () => `19.112.633/0001-10 e 34.002.229/0001-87`);
    const result = await matchDiscoveryCompanies({
      prisma: prisma as never,
      criteria: { country: "BR", signal: "anuncios-meta" },
      items: [
        scraped({
          name: "Central dos Benefícios",
          domain: "centraldosbeneficios.com.br",
        }),
      ],
      fetchHtml,
    });
    expect(result.verified).toHaveLength(1);
    expect(result.verified[0]?.cnpj).toBe("34002229000187");
    expect(result.verified[0]?.profile?.match).toMatchObject({
      method: "email_domain+site_footer",
      confidence: 99,
      tier: "high",
    });
  });

  it("classifies product-brand active CNPJs (e.g. Calima ERP -> Projetus TI) as medium marca/produto instead of dropping", async () => {
    const calimaRow = row({
      cnpj: "06376436000166",
      root: "06376436",
      tradeName: "PROJETUS TI",
      legalName: "PROJETUS TECNOLOGIA DA INFORMACAO LTDA",
      emailDomain: null,
    });
    expect(computeMatchAffinity("Calima ERP", "calima.com.br", calimaRow)).toEqual({
      nameOverlap: 0,
      domainLabelMatch: false,
    });

    const prisma = mockPrisma([calimaRow]);
    const result = await matchDiscoveryCompanies({
      prisma: prisma as never,
      criteria: { country: "BR", signal: "anuncios-meta" },
      items: [scraped({ name: "Calima ERP", domain: "calima.com.br" })],
      fetchHtml: vi.fn(async () => "CNPJ 06.376.436/0001-66"),
    });
    expect(result.verified).toHaveLength(0);
    expect(result.unconfirmed).toHaveLength(1);
    expect(result.unconfirmed[0]?.cnpj).toBe("06376436000166");
    expect(result.unconfirmed[0]?.profile?.match).toEqual({
      method: "site_footer",
      confidence: 70,
      tier: "medium",
      note: "marca/produto",
    });
  });

  it("caps normalized name+city (Layer E) at medium so uncorroborated name matches never enter verified high", async () => {
    const rows = [
      row({
        cnpj: "53113791000122",
        root: "53113791",
        tradeName: "TOTVS SA",
        legalName: "TOTVS S A",
        emailDomain: null,
        postalCode: "02511000",
        phone: "1120997000",
      }),
    ];
    const prisma = mockPrisma(rows);
    const result = await matchDiscoveryCompanies({
      prisma: prisma as never,
      criteria: { country: "BR", signal: "abertura-de-vagas", jobRoles: ["Vendedor"] },
      items: [
        scraped({
          name: "TOTVS SA",
          domain: undefined,
          domainOrigin: "none",
          city: "São Paulo",
          state: "SP",
        }),
      ],
    });
    expect(result.verified).toHaveLength(0);
    expect(result.unconfirmed).toHaveLength(1);
    expect(result.unconfirmed[0]?.profile?.match).toMatchObject({
      method: "name_city",
      tier: "medium",
    });
    expect(result.unconfirmed[0]?.profile?.match?.confidence).toBeLessThan(85);
  });

  it("flags strong disagreement across layers as conflict (low confidence, never verified)", async () => {
    const footerRow = row({
      cnpj: "13284396000198",
      root: "13284396",
      tradeName: "VIASOFT",
      legalName: "VMS SOLUCOES LTDA",
      emailDomain: null,
    });
    const emailRow = row({
      cnpj: "53113791000122",
      root: "53113791",
      tradeName: "VIASOFT HOLDING",
      legalName: "VIASOFT HOLDING LTDA",
      emailDomain: "viasoft.com.br",
    });
    const prisma = mockPrisma([footerRow, emailRow]);
    const result = await matchDiscoveryCompanies({
      prisma: prisma as never,
      criteria: { country: "BR", signal: "anuncios-meta" },
      items: [scraped({ name: "Viasoft", domain: "viasoft.com.br" })],
      fetchHtml: vi.fn(async () => "CNPJ 13.284.396/0001-98"),
    });
    expect(result.verified).toHaveLength(0);
    expect(result.unconfirmed).toHaveLength(0);
    const ev = result.events;
    expect(ev).toHaveLength(0); // spaceId omitted here
  });
});
