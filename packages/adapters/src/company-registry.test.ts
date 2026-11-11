import { isRetryableError } from "@althius/core";
import { describe, expect, it, vi } from "vitest";
import {
  BrasilApiRegistry,
  type CompanyRegistryProvider,
  FallbackRegistry,
  ReceitaWsRegistry,
} from "./company-registry.js";

const CNPJ = "11222333000181";

/** An invented answer in the shape BrasilAPI returns, recorded by hand. */
const FULL_ANSWER = {
  cnpj: CNPJ,
  razao_social: "ACME CARGAS LTDA",
  nome_fantasia: "ACME CARGAS",
  descricao_situacao_cadastral: "ATIVA",
  data_inicio_atividade: "2012-03-15",
  cnae_fiscal_descricao: "Transporte rodoviário de carga",
  municipio: "SAO PAULO",
  uf: "SP",
  logradouro: "AV PAULISTA",
  numero: "1000",
  complemento: "SALA 12",
  bairro: "BELA VISTA",
  cep: "01310100",
  email: "Contato@Acme.example",
  ddd_telefone_1: "1133334444",
  ddd_telefone_2: "11999998888",
  cnae_fiscal: 4930202,
  porte: "MICRO EMPRESA",
  opcao_pelo_simples: true,
  opcao_pelo_mei: false,
  capital_social: 50000,
  qsa: [{ nome_socio: "Pessoa Inventada" }, { nome_socio: "Outra Pessoa" }],
  identificador_matriz_filial: 1,
  cnaes_secundarios: [
    { codigo: 5211701, descricao: "Armazéns gerais - emissão de warrant" },
    { codigo: 0, descricao: "" },
  ],
};

function respond(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("BrasilApiRegistry", () => {
  it("maps a full BrasilAPI answer", async () => {
    const fetchMock = respond(FULL_ANSWER);
    const registry: CompanyRegistryProvider = new BrasilApiRegistry(fetchMock);
    expect(await registry.lookup(CNPJ)).toEqual({
      legalName: "ACME CARGAS LTDA",
      tradeName: "ACME CARGAS",
      status: "ATIVA",
      openedAt: "2012-03-15",
      mainActivity: "Transporte rodoviário de carga",
      city: "SAO PAULO",
      state: "SP",
      street: "AV PAULISTA",
      number: "1000",
      complement: "SALA 12",
      district: "BELA VISTA",
      postalCode: "01310100",
      email: "contato@acme.example",
      phone: "1133334444",
      cnaeCode: "4930202",
      size: "MICRO EMPRESA",
      simples: true,
      mei: false,
      capital: 50000,
      partners: 2,
      branch: "matriz",
      secondaryCnaes: [{ code: "5211701", description: "Armazéns gerais - emissão de warrant" }],
    });
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toBe(
      `https://brasilapi.com.br/api/cnpj/v1/${CNPJ}`,
    );
  });

  it("introduces itself, because the registry refuses anonymous clients", async () => {
    const fetchMock = respond(FULL_ANSWER);
    await new BrasilApiRegistry(fetchMock).lookup(CNPJ);
    const init = (
      fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    )[1];
    expect(init.headers["user-agent"]).toMatch(/^Althius\/\d/);
  });

  it("falls back to the second phone when the first is empty", async () => {
    const registry = new BrasilApiRegistry(
      respond({ ...FULL_ANSWER, ddd_telefone_1: "", ddd_telefone_2: "11999998888" }),
    );
    expect(await registry.lookup(CNPJ)).toMatchObject({ phone: "11999998888" });
  });

  it("tolerates missing fields", async () => {
    const registry = new BrasilApiRegistry(
      respond({ razao_social: "ACME CARGAS LTDA", nome_fantasia: "", municipio: null }),
    );
    expect(await registry.lookup(CNPJ)).toEqual({
      legalName: "ACME CARGAS LTDA",
      status: "unknown",
    });
  });

  it("returns null for an unknown CNPJ", async () => {
    const registry = new BrasilApiRegistry(respond({ message: "CNPJ não encontrado" }, 404));
    expect(await registry.lookup(CNPJ)).toBeNull();
  });

  it("throws a retryable error on network failure and on a server error", async () => {
    const offline = new BrasilApiRegistry(
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(offline.lookup(CNPJ)).rejects.toSatisfy(isRetryableError);
    const broken = new BrasilApiRegistry(respond({}, 503));
    await expect(broken.lookup(CNPJ)).rejects.toSatisfy(isRetryableError);
  });
});

/** An invented answer in the shape ReceitaWS returns, recorded by hand. */
const RECEITA_WS_ANSWER = {
  status: "OK",
  nome: "ACME CARGAS LTDA",
  fantasia: "ACME CARGAS",
  situacao: "ATIVA",
  abertura: "15/03/2012",
  atividade_principal: [{ code: "49.30-2-02", text: "Transporte rodoviário de carga" }],
  municipio: "SAO PAULO",
  uf: "SP",
  logradouro: "AV PAULISTA",
  numero: "1000",
  complemento: "SALA 12",
  bairro: "BELA VISTA",
  cep: "01.310-100",
  email: "Contato@Acme.example",
  telefone: "(11) 3333-4444 / (11) 99999-8888",
  porte: "DEMAIS",
  tipo: "FILIAL",
  atividades_secundarias: [
    { code: "52.11-7-01", text: "Armazéns gerais - emissão de warrant" },
    { code: "00.00-0-00", text: "Não informada" },
  ],
};

describe("ReceitaWsRegistry", () => {
  it("maps a full ReceitaWS answer, with the date as ISO and the first phone", async () => {
    const fetchMock = respond(RECEITA_WS_ANSWER);
    const registry: CompanyRegistryProvider = new ReceitaWsRegistry(fetchMock);
    expect(await registry.lookup(CNPJ)).toEqual({
      legalName: "ACME CARGAS LTDA",
      tradeName: "ACME CARGAS",
      status: "ATIVA",
      openedAt: "2012-03-15",
      mainActivity: "Transporte rodoviário de carga",
      city: "SAO PAULO",
      state: "SP",
      street: "AV PAULISTA",
      number: "1000",
      complement: "SALA 12",
      district: "BELA VISTA",
      postalCode: "01310100",
      email: "contato@acme.example",
      phone: "(11) 3333-4444",
      cnaeCode: "4930202",
      size: "DEMAIS",
      branch: "filial",
      secondaryCnaes: [{ code: "5211701", description: "Armazéns gerais - emissão de warrant" }],
    });
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toBe(
      `https://receitaws.com.br/v1/cnpj/${CNPJ}`,
    );
  });

  it("returns null when the registry reports an error status for the CNPJ", async () => {
    const registry = new ReceitaWsRegistry(respond({ status: "ERROR", message: "CNPJ inválido" }));
    expect(await registry.lookup(CNPJ)).toBeNull();
  });

  it("throws a retryable error when rate limited, offline or broken", async () => {
    await expect(new ReceitaWsRegistry(respond({}, 429)).lookup(CNPJ)).rejects.toSatisfy(
      isRetryableError,
    );
    await expect(new ReceitaWsRegistry(respond({}, 503)).lookup(CNPJ)).rejects.toSatisfy(
      isRetryableError,
    );
    const offline = new ReceitaWsRegistry(
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(offline.lookup(CNPJ)).rejects.toSatisfy(isRetryableError);
  });
});

describe("FallbackRegistry", () => {
  const found = { legalName: "ACME CARGAS LTDA", status: "ATIVA" };

  it("answers from the first registry and never asks the second", async () => {
    const second = { lookup: vi.fn(async () => null) };
    const registry = new FallbackRegistry({ lookup: async () => found }, second);
    expect(await registry.lookup(CNPJ)).toEqual(found);
    expect(second.lookup).not.toHaveBeenCalled();
  });

  it("does not ask the second when the first knows no such company", async () => {
    const second = { lookup: vi.fn(async () => found) };
    const registry = new FallbackRegistry({ lookup: async () => null }, second);
    expect(await registry.lookup(CNPJ)).toBeNull();
    expect(second.lookup).not.toHaveBeenCalled();
  });

  it("asks the second when the first fails", async () => {
    const registry = new FallbackRegistry(
      {
        lookup: async () => {
          throw new Error("down");
        },
      },
      { lookup: async () => found },
    );
    expect(await registry.lookup(CNPJ)).toEqual(found);
  });
});
