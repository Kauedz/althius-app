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
      query: { size: 50 },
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
  const lawsuits = {
    returned: 3,
    results: [
      { side: "PASSIVO", distribution_date: "2024-03-10T00:00:00", claim_value: 10000 },
      { side: "PASSIVO", distribution_date: "2025-08-01", claim_value: 2500.5 },
      { side: "ATIVO", distribution_date: "2023-01-20", claim_value: 500 },
    ],
  };

  it("counts the lawsuits, the sides, the latest date and the value of the claims", () => {
    const [item] = companyDataEvidence("lawsuits", CNPJ, lawsuits);
    expect(item).toMatchObject({
      sourceId: "lawsuits",
      title: "Processos judiciais",
      url: null,
      publishedAt: "2025-08-01T00:00:00.000Z",
      confidence: 0.9,
    });
    expect(item!.snippet).toContain("3 processos como parte");
    expect(item!.snippet).toContain("1 como autora");
    expect(item!.snippet).toContain("2 como ré");
    expect(item!.snippet).toContain("o mais recente em 01/08/2025");
    expect(item!.snippet).toContain("R$");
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
      results: [...lawsuits.results, { side: "PASSIVO", distribution_date: "2025-09-09" }],
    })[0]!.dedupeKey;
    expect(same).toBe(first);
    expect(more).not.toBe(first);
    expect(companyDataEvidence("lawsuits", "99999999000199", lawsuits)[0]!.dedupeKey).not.toBe(
      first,
    );
  });

  it("reads the debt, the tax compensation and the meal-voucher registry", () => {
    const debt = companyDataEvidence("debts", CNPJ, {
      registrations: [{ total_value: 1500.25 }, { total_value: 100 }],
    })[0]!;
    expect(debt.title).toBe("Dívida ativa");
    expect(debt.snippet).toContain("2 inscrições em dívida");
    expect(debt.snippet).toContain("R$");
    const filings = companyDataEvidence("perdcomp", CNPJ, {
      documents: [{ transmission_date: "2025-05-05" }],
    })[0]!;
    expect(filings.snippet).toContain("1 declaração");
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
    expect(calls[0]!.url).toContain(`/v2/legal/parties/cnpj/${CNPJ}?size=50`);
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
