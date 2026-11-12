import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { PlatformJobsDiscovery } from "./platform-jobs-discovery.js";

const baseRow = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: "TRANSLOG",
  openedAt: "2015-01-01",
  mainCnae: "4930202",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "6291",
  street: null,
  number: null,
  complement: null,
  district: null,
  districtKey: null,
  postalCode: null,
  phone: null,
  cityName: "CAMPINAS",
  legalName: "TRANSLOG TRANSPORTES LTDA",
  size: "03",
  capital: null,
  simples: false,
  mei: false,
  ...patch,
});

function jobs(rows: unknown[], base: CnpjBaseResult[]) {
  const fetcher = vi.fn(async () => Response.json(rows));
  const prisma = {
    $queryRaw: async () => base,
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  const provider = new PlatformJobsDiscovery({
    prisma: prisma as never,
    token: async () => "fake-token",
    fetcher: fetcher as never,
  });
  return { provider, fetcher };
}

describe("companies hiring, through the platform's job search", () => {
  const posting = (company: string, title: string) => ({
    companyName: company,
    title,
    city: "Campinas",
    state: "SP",
    jobUrl: "https://example.test/vaga",
  });

  it("finds each company hiring once, told apart in the registry with its facts", async () => {
    const { provider, fetcher } = jobs(
      [posting("Translog", "Motorista"), posting("Translog", "Motorista carreteiro")],
      [baseRow({})],
    );
    const found = await provider.search(
      // With the activity named, the registry tells the company by its name among those of that activity.
      {
        country: "BR",
        signal: "abertura-de-vagas",
        jobRoles: ["Motorista"],
        cnaes: ["4930202"],
        sizes: ["epp"],
      },
      5,
      undefined,
      undefined,
      { spaceId: "ws" },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      cnpj: "11222333000181",
      evidence: { typeId: "abertura-de-vagas" },
      profile: { size: "epp" },
    });
  });

  it("leaves out a company the registry cannot confirm when registry facts were asked", async () => {
    const { provider } = jobs([posting("Desconhecida", "Motorista")], []);
    const found = await provider.search(
      { country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"], sizes: ["epp"] },
      5,
    );
    expect(found).toEqual([]);
  });

  it("asks nothing without roles, and says it is not set up without the platform's key", async () => {
    const { provider, fetcher } = jobs([], []);
    expect(await provider.search({ country: "BR", signal: "abertura-de-vagas" }, 5)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    const keyless = new PlatformJobsDiscovery({
      prisma: {} as never,
      token: async () => undefined,
    });
    await expect(
      keyless.search({ country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"] }, 5),
    ).rejects.toThrow("not set up");
  });
});
