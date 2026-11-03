import { isRetryableError } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import { BrasilApiRegistry, type CompanyRegistryProvider } from "./company-registry.js";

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
  email: "Contato@Acme.example",
  ddd_telefone_1: "1133334444",
  ddd_telefone_2: "11999998888",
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
      email: "contato@acme.example",
      phone: "1133334444",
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
