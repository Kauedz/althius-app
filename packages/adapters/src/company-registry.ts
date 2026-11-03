import type { CompanyRegistry } from "@rakazo/contracts";

/** Looks a Brazilian company up by CNPJ in a public registry. */
export interface CompanyRegistryProvider {
  /** The registry's record, or null when it knows no company by that CNPJ. Network and server failures throw. */
  lookup(cnpj: string): Promise<CompanyRegistry | null>;
}

const BRASIL_API = "https://brasilapi.com.br/api/cnpj/v1/";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** BrasilAPI, which republishes the Receita Federal registry without a key. */
export class BrasilApiRegistry implements CompanyRegistryProvider {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async lookup(cnpj: string): Promise<CompanyRegistry | null> {
    const response = await this.fetcher(`${BRASIL_API}${cnpj}`, {
      // The registry answers 403 to a client that gives no name of its own.
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    if (response.status === 404 || response.status === 400) return null;
    // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
    if (!response.ok) {
      throw Object.assign(new Error(`The registry answered ${response.status}.`), {
        status: response.status,
      });
    }
    const body = (await response.json()) as Record<string, unknown>;
    const legalName = text(body.razao_social);
    if (!legalName) return null;
    const optional = {
      tradeName: text(body.nome_fantasia),
      openedAt: text(body.data_inicio_atividade),
      mainActivity: text(body.cnae_fiscal_descricao),
      city: text(body.municipio),
      state: text(body.uf),
      email: text(body.email)?.toLowerCase(),
      phone: text(body.ddd_telefone_1) ?? text(body.ddd_telefone_2),
    };
    return {
      legalName,
      status: text(body.descricao_situacao_cadastral) ?? "unknown",
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
    };
  }
}
