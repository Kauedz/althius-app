import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { BndesDiscovery, PncpTenderDiscovery } from "./public-signal-discovery.js";

const NOW = () => new Date("2026-11-07T12:00:00.000Z");

const contract = (over: Record<string, unknown> = {}) => ({
  tipoPessoa: "PJ",
  niFornecedor: "11222333000181",
  nomeRazaoSocialFornecedor: "ARROZEIRA ALFA LTDA",
  objetoContrato: "Fornecimento de arroz para a merenda escolar",
  valorGlobal: 120000,
  dataAssinatura: "2026-10-27",
  anoContrato: 2026,
  sequencialContrato: 74,
  orgaoEntidade: { cnpj: "92913318000181" },
  unidadeOrgao: { ufSigla: "RS" },
  ...over,
});

function answering(pages: unknown[][]) {
  return vi.fn(async (url: string | URL | Request) => {
    const page = Number(new URL(String(url)).searchParams.get("pagina") ?? "1");
    return new Response(JSON.stringify({ data: pages[page - 1] ?? [] }));
  }) as unknown as typeof fetch;
}

describe("companies that signed public contracts", () => {
  it("reads the national procurement portal for the last days, one company per supplier, with the contract as why", async () => {
    const fetcher = answering([
      [
        contract(),
        contract({ sequencialContrato: 75 }),
        contract({ tipoPessoa: "PF", niFornecedor: "12345678901" }),
        contract({ niFornecedor: "44555666000100", nomeRazaoSocialFornecedor: "BETA OBRAS SA" }),
      ],
    ]);
    const found = await new PncpTenderDiscovery({ fetcher, now: NOW }).search(
      DiscoveryCriteriaSchema.parse({ signal: "licitacoes" }),
      5,
    );
    const [url] = (fetcher as unknown as { mock: { calls: [string][] } }).mock.calls[0]!;
    expect(String(url)).toContain("https://pncp.gov.br/api/consulta/v1/contratos?");
    expect(String(url)).toContain("dataInicial=20261008");
    expect(String(url)).toContain("dataFinal=20261107");
    expect(found.map((company) => company.cnpj)).toEqual(["11222333000181", "44555666000100"]);
    expect(found[0]).toMatchObject({
      name: "Arrozeira Alfa Ltda",
      country: "BR",
      evidence: {
        typeId: "licitacoes",
        phrase: "Fornecimento de arroz para a merenda escolar",
        source: "PNCP",
        url: "https://pncp.gov.br/app/contratos/92913318000181/2026/74",
        publishedAt: "2026-10-27T00:00:00.000Z",
      },
    });
  });

  it("reads more pages until it has enough companies, and stops at the last", async () => {
    const fetcher = answering([
      [contract()],
      [contract({ niFornecedor: "44555666000100", nomeRazaoSocialFornecedor: "BETA" })],
    ]);
    const found = await new PncpTenderDiscovery({ fetcher, now: NOW }).search(
      DiscoveryCriteriaSchema.parse({ signal: "licitacoes" }),
      1,
    );
    expect(found.length).toBeGreaterThanOrEqual(1);
  });
});

const operation = (over: Record<string, unknown> = {}) => ({
  cliente: "DESTILARIA AGUA BONITA LTDA",
  cnpj: "50.227.255/0001-60",
  uf: "SP",
  municipio: "TARUMA",
  data_da_contratacao: "2026-08-31T00:00:00",
  produto: "BNDES FINAME",
  valor_contratado_reais: 50000000,
  ...over,
});

describe("companies BNDES financed", () => {
  it("reads both lists of operations for the state, newest first, within the last year, companies only", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const resource = new URL(String(url)).searchParams.get("resource_id");
      const records =
        resource === "6f56b78c-510f-44b6-8274-78a5b7e931f4"
          ? [operation(), operation({ data_da_contratacao: "2024-01-10T00:00:00" })]
          : [
              {
                ...operation({ cliente: "PESSOA FISICA", cpf_cnpj: "***.456.789-**" }),
                cnpj: undefined,
              },
              {
                ...operation({ cliente: "GAMA GRAOS LTDA", cpf_cnpj: "11.222.333/0001-81" }),
                cnpj: undefined,
                valor_da_operacao_em_reais: 250000,
              },
            ];
      return new Response(JSON.stringify({ result: { records } }));
    }) as unknown as typeof fetch;
    const found = await new BndesDiscovery({ fetcher, now: NOW }).search(
      DiscoveryCriteriaSchema.parse({ signal: "financiamento-bndes-finep", state: "SP" }),
      5,
    );
    const [first] = (fetcher as unknown as { mock: { calls: [string][] } }).mock.calls[0]!;
    const params = new URL(String(first)).searchParams;
    expect(params.get("filters")).toBe('{"uf":"SP"}');
    expect(params.get("sort")).toBe("data_da_contratacao desc");
    expect(found.map((company) => company.cnpj)).toEqual(["50227255000160", "11222333000181"]);
    expect(found[0]).toMatchObject({
      name: "Destilaria Agua Bonita Ltda",
      state: "SP",
      city: "Taruma",
      evidence: {
        typeId: "financiamento-bndes-finep",
        phrase: "BNDES FINAME: R$ 50.000.000",
        source: "BNDES",
        publishedAt: "2026-08-31T00:00:00.000Z",
      },
    });
  });

  it("enriches PNCP suppliers from the local base, dropping only those the base proves outside the state/CNAE filters", async () => {
    const fetcher = answering([
      [
        contract({ niFornecedor: "11222333000181", nomeRazaoSocialFornecedor: "ALPHA" }),
        contract({ niFornecedor: "44555666000100", nomeRazaoSocialFornecedor: "BETA" }),
      ],
    ]);
    const prisma = {
      $queryRaw: vi.fn(async () => [
        {
          cnpj: "44555666000100",
          root: "44555666",
          headOffice: true,
          tradeName: "BETA TECH",
          openedAt: "2020-01-01",
          mainCnae: "6201501",
          secondaryCnaes: [],
          state: "SP",
          cityCode: "7107",
          street: null,
          number: null,
          complement: null,
          district: null,
          districtKey: null,
          postalCode: null,
          phone: null,
          cityName: "SAO PAULO",
          legalName: "BETA TECH LTDA",
          size: "03",
          capital: 100_000,
          simples: false,
          mei: false,
        },
      ]),
    };
    const found = await new PncpTenderDiscovery({
      fetcher,
      now: NOW,
      prisma: prisma as never,
    }).search(
      DiscoveryCriteriaSchema.parse({ signal: "licitacoes", state: "SP", cnaes: ["6201"] }),
      1,
    );
    // ALPHA is not in the local base, so nothing proves it outside SP or the CNAE: it stays for review. BETA is, and
    // takes its state and CNAE from the base.
    expect(found.map((c) => c.cnpj)).toEqual(["11222333000181", "44555666000100"]);
    expect(found[1]?.profile?.cnae?.code).toBe("6201501");
  });
});
