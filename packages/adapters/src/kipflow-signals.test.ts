import { brlToCostMicros } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  COMPANY_DATA_SOURCES,
  companyDataCall,
  companyDataEvidence,
  isCompanyDataSource,
  KipflowSignalCollector,
} from "./kipflow-signals.js";

const CNPJ = "11222333000181";
const tag = { organizationId: "org", spaceId: "ws" };

/** The service answering every call with one body, remembering what it was asked. */
function service(status: number, body: unknown = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string> });
    return new Response(JSON.stringify(body), { status });
  });
  return { fetcher, calls };
}

const collector = (fetcher: unknown, token: string | null = "kf-key") =>
  new KipflowSignalCollector({ token: async () => token ?? undefined, fetcher: fetcher as never });

describe("what a check of a company's own records asks", () => {
  it("is by the CNPJ, at the path of the service, with the price list's value to stand in for the charge", () => {
    expect(companyDataCall("lawsuits", CNPJ)).toEqual({
      path: `/v2/legal/parties/cnpj/${CNPJ}`,
      query: { size: 100 },
      referenceBrl: 5,
    });
    expect(companyDataCall("debts", CNPJ)).toMatchObject({
      path: `/v2/companies/${CNPJ}/debts`,
      referenceBrl: 0.49,
    });
    expect(companyDataCall("perdcomp", CNPJ)).toMatchObject({
      path: `/v2/companies/${CNPJ}/perdcomp`,
      referenceBrl: 0.73,
    });
    expect(companyDataCall("pat", CNPJ)).toMatchObject({
      path: `/v2/companies/${CNPJ}/pat`,
      referenceBrl: 0.04,
    });
  });

  it("knows which sources are its own", () => {
    expect(COMPANY_DATA_SOURCES.every((source) => isCompanyDataSource(source))).toBe(true);
    expect(isCompanyDataSource("news")).toBe(false);
  });
});

describe("what an answer says as evidence", () => {
  const ROOT_OF = CNPJ.slice(0, 8);
  const lawsuit = (own: {
    side: string;
    distributed: string;
    valor?: number;
    area?: string;
    archived?: string;
  }) => ({
    case_number: "0001234-56.2024.8.26.0100",
    area: own.area ?? "CIVEL",
    court: "TJSP",
    distribution_date: own.distributed,
    filing_date: own.distributed,
    data_processamento: "2026-11-01T00:00:00",
    claim_value: { moeda: "BRL", valor: own.valor ?? 0 },
    provider_status: own.archived ? { data_arquivamento: own.archived } : {},
    parties: [
      {
        type: "PJ",
        name: "OUTRA PARTE",
        side: own.side === "ATIVO" ? "PASSIVO" : "ATIVO",
        cnpj: "99999999000199",
        cnpj_raiz: "99999999",
      },
      { type: "PJ", name: "A EMPRESA", side: own.side, cnpj: CNPJ, cnpj_raiz: ROOT_OF },
    ],
  });
  const lawsuits = {
    returned: 3,
    results: [
      lawsuit({ side: "PASSIVO", distributed: "2024-03-10T00:00:00", valor: 10000 }),
      lawsuit({ side: "PASSIVO", distributed: "2025-08-01", valor: 2500.5, area: "TRABALHISTA" }),
      lawsuit({ side: "ATIVO", distributed: "2023-01-20", valor: 500, archived: "2024-01-01" }),
    ],
  };

  it("counts the lawsuits, the side of the company, the areas, the ones still going and the value of the claims", () => {
    const [item] = companyDataEvidence("lawsuits", CNPJ, lawsuits);
    expect(item).toMatchObject({
      sourceId: "lawsuits",
      title: "Processos judiciais",
      url: null,
      // The date the case was distributed, not the day the service processed it.
      publishedAt: "2025-08-01T00:00:00.000Z",
      confidence: 0.9,
    });
    expect(item!.snippet).toContain("3 processos como parte");
    expect(item!.snippet).toContain("1 como autora");
    expect(item!.snippet).toContain("2 como ré");
    expect(item!.snippet).toContain("distribuído em 01/08/2025");
    expect(item!.snippet).toContain("2 sem arquivamento");
    expect(item!.snippet).toContain("CIVEL 2");
    expect(item!.snippet).toContain("TRABALHISTA 1");
    expect(item!.snippet).toContain("R$ 13.000,50");
    expect(item!.snippet).not.toContain("Pelo menos");
  });

  it("says 'at least' when the list is as long as the service gives", () => {
    const full = {
      returned: 100,
      results: Array.from({ length: 100 }, () =>
        lawsuit({ side: "PASSIVO", distributed: "2025-01-01" }),
      ),
    };
    expect(companyDataEvidence("lawsuits", CNPJ, full)[0]!.snippet).toContain(
      "Pelo menos 100 processos",
    );
  });

  it("finds the list whatever the service named it, and says nothing when it is empty", () => {
    expect(companyDataEvidence("lawsuits", CNPJ, { results: [] })).toEqual([]);
    expect(companyDataEvidence("lawsuits", CNPJ, {})).toEqual([]);
    expect(companyDataEvidence("lawsuits", CNPJ, null)).toEqual([]);
    expect(companyDataEvidence("perdcomp", CNPJ, [{ date: "2025-01-02" }])).toHaveLength(1);
  });

  it("gives the same answer the same key, and a new item or a newer one another", () => {
    const first = companyDataEvidence("lawsuits", CNPJ, lawsuits)[0]!.dedupeKey;
    const same = companyDataEvidence("lawsuits", CNPJ, structuredClone(lawsuits))[0]!.dedupeKey;
    const more = companyDataEvidence("lawsuits", CNPJ, {
      results: [...lawsuits.results, lawsuit({ side: "PASSIVO", distributed: "2025-09-09" })],
    })[0]!.dedupeKey;
    expect(same).toBe(first);
    expect(more).not.toBe(first);
    expect(companyDataEvidence("lawsuits", "99999999000199", lawsuits)[0]!.dedupeKey).not.toBe(
      first,
    );
  });

  it("reads the debt from the summary the service gives, and says nothing when there is none", () => {
    expect(
      companyDataEvidence("debts", CNPJ, {
        cnpj: CNPJ,
        summary: { count: 0, total: null },
        debts: [],
      }),
    ).toEqual([]);
    const debt = companyDataEvidence("debts", CNPJ, {
      cnpj: CNPJ,
      summary: { count: 2, total: 1600.25, fgts_total: null },
      debts: [{ number: "1" }, { number: "2" }],
    })[0]!;
    expect(debt.title).toBe("Dívida ativa");
    expect(debt.snippet).toContain("2 inscrições em dívida");
    expect(debt.snippet).toContain("R$ 1.600,25");
    // With no summary, the list is counted.
    expect(
      companyDataEvidence("debts", CNPJ, { registrations: [{ total_value: 1 }] })[0]!.snippet,
    ).toContain("1 inscrição em dívida");
  });

  it("reads the fleet from its totals: how many vehicles and of what types, the biggest first", () => {
    const fleet = companyDataEvidence("fleet", CNPJ, {
      cnpj: CNPJ,
      vehicle_count: 22,
      by_type: [
        { vehicle_type: "AUTOMOVEL", count: 4 },
        { vehicle_type: "CAMINHAO", count: 15 },
        { vehicle_type: "MOTOCICLETA", count: 3 },
        { vehicle_type: "ONIBUS", count: 0 },
      ],
    })[0]!;
    expect(fleet.title).toBe("Frota de veículos");
    expect(fleet.snippet).toBe(
      "22 veículos registrados no CNPJ (CAMINHAO: 15, AUTOMOVEL: 4, MOTOCICLETA: 3).",
    );
    expect(companyDataEvidence("fleet", CNPJ, { vehicle_count: 0, by_type: [] })).toEqual([]);
    expect(companyDataEvidence("fleet", CNPJ, null)).toEqual([]);
    expect(companyDataCall("fleet", CNPJ)).toEqual({
      path: `/v2/companies/${CNPJ}/fleet`,
      query: {},
      referenceBrl: 3.84,
    });
  });

  it("reads the tax compensation filings and the meal-voucher registry", () => {
    const filings = companyDataEvidence("perdcomp", CNPJ, {
      cnpj: CNPJ,
      declarations: [
        { number: "1", transmission_date: "2025-05-05", status: "A" },
        { number: "2", transmission_date: "2008-11-27", status: "B" },
      ],
    })[0]!;
    expect(filings.snippet).toContain("2 declarações");
    expect(filings.snippet).toContain("o mais recente em 05/05/2025");
    expect(filings.publishedAt).toBe("2025-05-05T00:00:00.000Z");
    const pat = companyDataEvidence("pat", CNPJ, { registered: true, status: "ATIVO" })[0]!;
    expect(pat.title).toBe("Cadastro no PAT");
    expect(companyDataEvidence("pat", CNPJ, {})).toEqual([]);
  });
});

describe("the collector of the company data", () => {
  it("asks the service by the CNPJ with the key in its header and answers the evidence and the real cost", async () => {
    const { fetcher, calls } = service(200, {
      data: { results: [{ side: "PASSIVO", distribution_date: "2025-08-01" }] },
      cost: 5,
    });
    const onCost = vi.fn();
    const result = await collector(fetcher).collect(
      { name: "Acme", cnpj: CNPJ },
      "lawsuits",
      tag,
      onCost,
    );
    expect(calls[0]!.url).toContain(`/v2/legal/parties/cnpj/${CNPJ}?size=100`);
    expect(calls[0]!.headers["X-API-Key"]).toBe("kf-key");
    expect(result.items).toHaveLength(1);
    expect(result.error).toBeUndefined();
    expect(result.costMicros).toBe(brlToCostMicros(5));
    expect(onCost).toHaveBeenCalledWith(brlToCostMicros(5));
  });

  it("takes the CNPJ without its mask", async () => {
    const { fetcher, calls } = service(200, { data: {} });
    await collector(fetcher).collect({ name: "Acme", cnpj: "11.222.333/0001-81" }, "pat", tag);
    expect(calls[0]!.url).toContain(`/v2/companies/${CNPJ}/pat`);
  });

  it("finds nothing, without an error, when the service knows nothing of the company", async () => {
    const { fetcher } = service(404);
    expect(await collector(fetcher).collect({ name: "Acme", cnpj: CNPJ }, "pat", tag)).toEqual({
      sourceId: "pat",
      items: [],
      costMicros: 0,
    });
  });

  it("charges the price list's value when the answer does not say what it cost", async () => {
    const { fetcher } = service(200, { data: { registrations: [{ total_value: 1 }] } });
    const result = await collector(fetcher).collect({ name: "Acme", cnpj: CNPJ }, "debts", tag);
    expect(result.costMicros).toBe(brlToCostMicros(0.49));
  });

  it("makes no call without a CNPJ, a key or one of its sources", async () => {
    const { fetcher } = service(200, { data: {} });
    expect((await collector(fetcher).collect({ name: "Acme" }, "pat", tag)).error).toBe(
      "The company's CNPJ is needed.",
    );
    expect(
      (await collector(fetcher).collect({ name: "Acme", cnpj: "123" }, "pat", tag)).error,
    ).toBe("The company's CNPJ is needed.");
    expect(
      (await collector(fetcher, null).collect({ name: "Acme", cnpj: CNPJ }, "pat", tag)).error,
    ).toBe("not_configured");
    expect(
      (await collector(fetcher).collect({ name: "Acme", cnpj: CNPJ }, "news", tag)).error,
    ).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [401, "not_configured"],
    [402, "out_of_balance"],
    [429, "unavailable"],
    [500, "unavailable"],
  ])("answers an error of kind %s for a %i, with the evidence empty", async (status, kind) => {
    const { fetcher } = service(status);
    const result = await collector(fetcher).collect({ name: "Acme", cnpj: CNPJ }, "debts", tag);
    expect(result.items).toEqual([]);
    expect(result.error).toBe(kind);
  });
});
