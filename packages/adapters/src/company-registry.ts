import type { CompanyRegistry } from "@althius/contracts";

/** A person who is a partner or officer of a company, as the public registry lists them. */
export type RegistryPartner = {
  name: string;
  /** Their qualification in the company, such as "Sócio-Administrador". */
  role?: string;
};

/** Looks a Brazilian company up by CNPJ in a public registry. */
export interface CompanyRegistryProvider {
  /** The registry's record, or null when it knows no company by that CNPJ. Network and server failures throw. */
  lookup(cnpj: string): Promise<CompanyRegistry | null>;
  /**
   * The people (not companies) among the partners the registry lists, or null when it knows no company by that CNPJ.
   * Asked for only when a person wants the company's partners: the names are not kept with every lookup, and the
   * registry's masked personal document numbers are never read.
   */
  partners?(cnpj: string): Promise<RegistryPartner[] | null>;
}

/** The qualification without the registry's numeric code ("49-Sócio-Administrador" is "Sócio-Administrador"). */
function partnerRole(value: unknown): string | undefined {
  const role = text(value)?.replace(/^\d+\s*-\s*/, "");
  return role || undefined;
}

/** A partner name that is a company (a holding, a limited company), which the registry mixes in with the people. */
const COMPANY_NAME =
  /\b(ltda|s\.?\/?a\.?|eireli|epp|holding|participa[cç][oõ]es|empreendimentos|investimentos|administradora|incorporadora|fundo|associa[cç][aã]o|cooperativa)\b|\b(me|mei)$/i;

const BRASIL_API = "https://brasilapi.com.br/api/cnpj/v1/";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A CNAE code, digits only, when it is a real one: a mirror writes "0" or "00.00-0-00" for none. */
function cnaeDigits(value: unknown): string | undefined {
  const digits = String(value ?? "").replace(/\D/g, "");
  return /^\d{7}$/.test(digits) && Number(digits) > 0
    ? digits
    : /^\d{6}$/.test(digits) && Number(digits) > 0
      ? `0${digits}`
      : undefined;
}

/** The secondary activities a registry lists, as code and description, the empty ones left out. */
function secondaryCnaes(pairs: unknown[][]): { code: string; description: string }[] | undefined {
  const list = pairs.flatMap(([code, description]) => {
    const digits = cnaeDigits(code);
    return digits ? [{ code: digits, description: text(description) ?? "" }] : [];
  });
  return list.length > 0 ? list : undefined;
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
      street: text(body.logradouro),
      number: text(body.numero),
      complement: text(body.complemento),
      district: text(body.bairro),
      postalCode: text(body.cep)?.replace(/\D/g, ""),
      email: text(body.email)?.toLowerCase(),
      phone: text(body.ddd_telefone_1) ?? text(body.ddd_telefone_2),
      cnaeCode: cnaeDigits(body.cnae_fiscal),
      size: text(body.porte),
      simples: typeof body.opcao_pelo_simples === "boolean" ? body.opcao_pelo_simples : undefined,
      mei: typeof body.opcao_pelo_mei === "boolean" ? body.opcao_pelo_mei : undefined,
      capital: typeof body.capital_social === "number" ? body.capital_social : undefined,
      partners: Array.isArray(body.qsa) ? body.qsa.length : undefined,
      branch:
        body.identificador_matriz_filial === 1
          ? ("matriz" as const)
          : body.identificador_matriz_filial === 2
            ? ("filial" as const)
            : undefined,
      secondaryCnaes: secondaryCnaes(
        Array.isArray(body.cnaes_secundarios)
          ? body.cnaes_secundarios.map((item: { codigo?: unknown; descricao?: unknown }) => [
              item.codigo,
              item.descricao,
            ])
          : [],
      ),
    };
    return {
      legalName,
      status: text(body.descricao_situacao_cadastral) ?? "unknown",
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
    };
  }

  async partners(cnpj: string): Promise<RegistryPartner[] | null> {
    const response = await this.fetcher(`${BRASIL_API}${cnpj}`, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    if (response.status === 404 || response.status === 400) return null;
    if (!response.ok) {
      throw Object.assign(new Error(`The registry answered ${response.status}.`), {
        status: response.status,
      });
    }
    const body = (await response.json()) as { qsa?: unknown };
    const list = Array.isArray(body.qsa) ? (body.qsa as Record<string, unknown>[]) : [];
    // 2 is a person; 1 is a company and 3 a foreigner, whom the registry names by country only.
    return list.flatMap((item) => {
      const name = text(item.nome_socio);
      if (!name || item.identificador_de_socio !== 2) return [];
      const role = partnerRole(item.qualificacao_socio);
      return [{ name, ...(role ? { role } : {}) }];
    });
  }
}

const RECEITA_WS = "https://receitaws.com.br/v1/cnpj/";

/** ReceitaWS writes dates as dd/mm/yyyy; the rest of the product keeps ISO dates. */
function isoDate(value: unknown): string | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text(value) ?? "");
  return match ? `${match[3]}-${match[2]}-${match[1]}` : undefined;
}

/** ReceitaWS, a second public mirror of the Receita Federal registry, read without a key. */
export class ReceitaWsRegistry implements CompanyRegistryProvider {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async lookup(cnpj: string): Promise<CompanyRegistry | null> {
    const response = await this.fetcher(`${RECEITA_WS}${cnpj}`, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    // 429 is the free plan's rate limit, so it is worth asking again later.
    if (!response.ok) {
      throw Object.assign(new Error(`The registry answered ${response.status}.`), {
        status: response.status,
      });
    }
    const body = (await response.json()) as Record<string, unknown>;
    const legalName = text(body.nome);
    if (body.status === "ERROR" || !legalName) return null;
    const activity = Array.isArray(body.atividade_principal) ? body.atividade_principal[0] : null;
    const optional = {
      tradeName: text(body.fantasia),
      openedAt: isoDate(body.abertura),
      mainActivity: text((activity as { text?: unknown } | null)?.text),
      city: text(body.municipio),
      state: text(body.uf),
      street: text(body.logradouro),
      number: text(body.numero),
      complement: text(body.complemento),
      district: text(body.bairro),
      postalCode: text(body.cep)?.replace(/\D/g, ""),
      email: text(body.email)?.toLowerCase(),
      phone: text(body.telefone)?.split("/")[0]?.trim() || undefined,
      cnaeCode: cnaeDigits((activity as { code?: unknown } | null)?.code),
      size: text(body.porte),
      branch:
        text(body.tipo)?.toUpperCase() === "MATRIZ"
          ? ("matriz" as const)
          : text(body.tipo)?.toUpperCase() === "FILIAL"
            ? ("filial" as const)
            : undefined,
      secondaryCnaes: secondaryCnaes(
        Array.isArray(body.atividades_secundarias)
          ? body.atividades_secundarias.map((item: { code?: unknown; text?: unknown }) => [
              item.code,
              item.text,
            ])
          : [],
      ),
    };
    return {
      legalName,
      status: text(body.situacao) ?? "unknown",
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
    };
  }

  async partners(cnpj: string): Promise<RegistryPartner[] | null> {
    const response = await this.fetcher(`${RECEITA_WS}${cnpj}`, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    if (!response.ok) {
      throw Object.assign(new Error(`The registry answered ${response.status}.`), {
        status: response.status,
      });
    }
    const body = (await response.json()) as Record<string, unknown>;
    if (body.status === "ERROR" || !text(body.nome)) return null;
    const list = Array.isArray(body.qsa) ? (body.qsa as Record<string, unknown>[]) : [];
    // This registry does not say whether a partner is a person: companies are told apart by their legal form.
    return list.flatMap((item) => {
      const name = text(item.nome);
      if (!name || COMPANY_NAME.test(name)) return [];
      const role = partnerRole(item.qual);
      return [{ name, ...(role ? { role } : {}) }];
    });
  }
}

/** Asks the second registry only when the first one is down, never when it simply knows no such company. */
export class FallbackRegistry implements CompanyRegistryProvider {
  constructor(
    private readonly first: CompanyRegistryProvider,
    private readonly second: CompanyRegistryProvider,
  ) {}

  lookup(cnpj: string): Promise<CompanyRegistry | null> {
    return this.first.lookup(cnpj).catch(() => this.second.lookup(cnpj));
  }

  async partners(cnpj: string): Promise<RegistryPartner[] | null> {
    const second = this.second;
    return (
      this.first.partners?.(cnpj).catch(() => second.partners?.(cnpj) ?? null) ??
      second.partners?.(cnpj) ??
      null
    );
  }
}
