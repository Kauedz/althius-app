import type { CandidateProfile, CompanyRegistry, CompanySize } from "@althius/contracts";
import { estimatedAnnualRevenueForSize, highReceitaMatch, normalizeCnpj } from "@althius/contracts";
import type { CompanyRegistryProvider } from "./company-registry.js";
import type { FoundCompany } from "./discovery-provider.js";
import { costMicrosOf, stateCodeOf } from "./discovery-provider.js";
import type { CostReport } from "./enrichment.js";
import { isBoardTemplateCnpj } from "./hiring-company-cnpj.js";
import type { PostalCodeProvider } from "./postal-code.js";

/** Finds the CNPJ of a company from what the map knows of it. Null when none is found; failures throw. */
export interface CnpjFinder {
  find(
    company: { name: string; city?: string; state?: string; domain?: string },
    onCost?: CostReport,
  ): Promise<string | null>;
}

/** A CNPJ as it is written in a page: 00.000.000/0000-00, with or without the punctuation. */
const CNPJ_PATTERN = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;

/** One web search for a company's CNPJ may spend at most this, in US dollars. */
const MAX_COST_PER_CNPJ_SEARCH_USD = "0.005";

/** Every valid CNPJ written in a text, in the order they appear, without repeats. */
export function cnpjsIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(CNPJ_PATTERN)) {
    const cnpj = normalizeCnpj(match[0]);
    if (cnpj && !found.includes(cnpj)) found.push(cnpj);
  }
  return found;
}

/**
 * Looks the CNPJ up on the web through the operator's data service: a search for the company's name, city and "CNPJ"
 * finds the registry pages that list it. Only CNPJs with valid check digits are kept; the registry then confirms the
 * company is the same one.
 */
export class WebSearchCnpjFinder implements CnpjFinder {
  private readonly fetcher: typeof fetch;
  private readonly credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;

  constructor(options: {
    credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;
    fetcher?: typeof fetch;
  }) {
    this.credentials = options.credentials;
    this.fetcher = options.fetcher ?? fetch;
  }

  async find(
    company: { name: string; city?: string; state?: string },
    onCost?: CostReport,
  ): Promise<string | null> {
    const credentials = await this.credentials();
    if (!credentials) throw new Error("Enrichment is not set up");
    const q = [`"${company.name}"`, company.city, company.state, "CNPJ"].filter(Boolean).join(" ");
    const response = await this.fetcher(
      `${credentials.baseUrl.replace(/\/+$/, "")}/call/treg.web.search`,
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "X-Treg-Token": credentials.token,
          "X-Treg-Route-Max-Cost": MAX_COST_PER_CNPJ_SEARCH_USD,
        },
        body: JSON.stringify({ q }),
      },
    );
    if (!response.ok) {
      throw Object.assign(new Error(`The data service answered ${response.status}.`), {
        status: response.status,
      });
    }
    const answer = (await response.json()) as {
      output?: unknown;
      _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null;
    };
    const cost = costMicrosOf(response, answer);
    if (cost !== undefined) onCost?.(cost);
    // Titles, snippets and links of every result, read as text: wherever the CNPJ is written, it is found.
    return cnpjsIn(JSON.stringify(answer.output ?? {}))[0] ?? null;
  }
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ");

/** Words that say nothing about which company it is. */
const COMMON = new Set([
  "ltda",
  "eireli",
  "empresa",
  "comercio",
  "servicos",
  "industria",
  "brasil",
  "grupo",
  "cia",
  "the",
  "and",
]);

const PREPOSITIONS = new Set(["de", "da", "do", "em", "na", "no", "ao", "as", "os", "um", "e"]);

const compact = (value: string) => fold(value).replace(/\s+/g, "");

const words = (value: string) =>
  fold(value)
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !COMMON.has(word) && !PREPOSITIONS.has(word));

/**
 * Whether the registry's company is the one on the map: they share a distinctive word of the name, and the city when
 * both say one. A CNPJ found on the web can belong to another company, so nothing is taken from the registry without
 * this.
 */
export function sameCompany(found: FoundCompany, registry: CompanyRegistry): boolean {
  // If the company comes from a job posting or has an identified CNPJ, the vacancy location often
  // diverges from the registered head office (matriz). For map listings, the city must match.
  const isVagaOrCnpj = found.evidence?.source === "vagas" || Boolean(found.cnpj);
  const city = found.location?.city ?? found.city;
  if (!isVagaOrCnpj && city && registry.city && fold(city).trim() !== fold(registry.city).trim()) {
    return false;
  }

  if (found.domain && registry.email) {
    const emailDomain = registry.email.split("@")[1]?.trim().toLowerCase();
    const companyDomain = found.domain.trim().toLowerCase();
    if (
      emailDomain &&
      (emailDomain === companyDomain ||
        emailDomain.endsWith(`.${companyDomain}`) ||
        companyDomain.endsWith(`.${emailDomain}`))
    ) {
      return true;
    }
  }

  const compactFound = compact(found.name);
  const compactLegal = compact(registry.legalName);
  const compactTrade = compact(registry.tradeName ?? "");

  if (compactFound && (compactFound === compactTrade || compactFound === compactLegal)) {
    return true;
  }

  const mapWords = new Set(words(found.name));
  if (mapWords.size === 0) return false;

  const registryWords = [...words(registry.legalName), ...words(registry.tradeName ?? "")];
  if (registryWords.some((word) => mapWords.has(word))) {
    return true;
  }

  if (
    compactTrade &&
    (compactFound === compactTrade ||
      (compactFound.length >= 4 && compactTrade.includes(compactFound)))
  ) {
    return true;
  }

  return false;
}

/** The size in the four words the product uses. */
export function sizeOf(registry: CompanyRegistry): CompanySize | undefined {
  if (registry.mei) return "mei";
  const size = fold(registry.size ?? "");
  if (!size) return undefined;
  if (size.includes("mei")) return "mei";
  if (size.includes("micro") || size === "01" || size === "me") return "me";
  if (size.includes("pequeno") || size === "03" || size === "epp") return "epp";
  if (
    size.includes("demais") ||
    size.includes("grande") ||
    size.includes("medio") ||
    size.includes("outro") ||
    size === "05"
  ) {
    return "demais";
  }
  return "demais";
}

/** What the registry adds to a company's profile. */
function registryProfile(registry: CompanyRegistry): Partial<CandidateProfile> {
  const size = sizeOf(registry);
  return {
    ...(registry.cnaeCode
      ? {
          cnae: {
            code: registry.cnaeCode.slice(0, 10),
            description: (registry.mainActivity ?? "").slice(0, 300),
          },
        }
      : {}),
    ...(size ? { size, estimatedAnnualRevenue: estimatedAnnualRevenueForSize(size) } : {}),
    ...(registry.simples !== undefined ? { simples: registry.simples } : {}),
    ...(registry.mei !== undefined ? { mei: registry.mei } : {}),
    ...(registry.capital !== undefined ? { capital: registry.capital } : {}),
    ...(registry.openedAt ? { openedAt: registry.openedAt } : {}),
    ...(registry.partners !== undefined ? { partners: registry.partners } : {}),
    ...(registry.branch ? { branch: registry.branch } : {}),
    ...(registry.secondaryCnaes?.length
      ? { secondaryCnaes: registry.secondaryCnaes.slice(0, 100) }
      : {}),
    registryStatus: (registry.status ?? "ATIVA").slice(0, 60),
    match: highReceitaMatch(),
  };
}

/** A registry's capitals read as a name: "BELA VISTA" as "Bela Vista". */
const titled = (value: string | undefined) =>
  value
    ? value
        .toLocaleLowerCase("pt-BR")
        .replace(
          /(^|\s)(\p{L})/gu,
          (_, space: string, letter: string) => `${space}${letter.toLocaleUpperCase("pt-BR")}`,
        )
    : undefined;

/** The address the map gave, with what it left out filled in from the registry. */
function withRegistryAddress(
  location: FoundCompany["location"],
  registry: CompanyRegistry,
): FoundCompany["location"] {
  const fromRegistry = {
    street: titled(registry.street),
    number: registry.number,
    district: titled(registry.district),
    city: titled(registry.city),
    state: registry.state ? stateCodeOf(registry.state) : undefined,
    postalCode: registry.postalCode,
  };
  const filled = Object.fromEntries(
    Object.entries(fromRegistry).filter(
      ([key, value]) => value && !location?.[key as keyof typeof location],
    ),
  );
  return {
    ...(location ?? {}),
    ...filled,
    // Registry city and state take precedence as the official headquarters source (CNPJ > vaga)
    ...(fromRegistry.city ? { city: fromRegistry.city } : {}),
    ...(fromRegistry.state ? { state: fromRegistry.state } : {}),
  };
}

/**
 * The second step of a search: from what the map says of a company, its CNPJ and what the public registry holds about
 * it (CNAE, size, Simples or MEI, capital, age, how many partners). A step that fails or finds nothing leaves the company
 * as the map gave it: a lead is never lost for lacking these.
 */
export async function enrichFromRegistry(
  company: FoundCompany,
  deps: CascadeDeps,
): Promise<FoundCompany> {
  // A company the registry already confirmed, as the base gives it, needs no lookup.
  const confirmed =
    company.cnpj && company.profile?.registryStatus
      ? company
      : await confirmByRegistry(company, deps);
  return deps.postalCodes ? placeByPostalCode(confirmed, deps.postalCodes) : confirmed;
}

/** What the second step reads with: the CNPJ finder, the registry and, to place a company, the CEP service. */
export type ReceitaLookupMemo = {
  cnpj: Map<string, Promise<string | null>>;
  registry: Map<string, Promise<CompanyRegistry | null>>;
};

export type CascadeDeps = {
  cnpj: CnpjFinder;
  registry: CompanyRegistryProvider;
  postalCodes?: PostalCodeProvider | undefined;
  onCost?: CostReport;
  memo?: ReceitaLookupMemo;
};

/** A company with no point on the map gets its CEP's, when the CEP service knows one; a failure leaves it as it was. */
async function placeByPostalCode(
  company: FoundCompany,
  postalCodes: PostalCodeProvider,
): Promise<FoundCompany> {
  const location = company.location ?? {};
  const cep = (location.postalCode ?? "").replace(/\D/g, "");
  if ((location.latitude !== undefined && location.longitude !== undefined) || cep.length !== 8) {
    return company;
  }
  const found = await postalCodes.lookup(cep, { number: location.number }).catch(() => null);
  if (found?.latitude === undefined || found.longitude === undefined) return company;
  return {
    ...company,
    location: { ...location, latitude: found.latitude, longitude: found.longitude },
  };
}

function withoutUnconfirmedCnpj(company: FoundCompany): FoundCompany {
  if (!company.cnpj) return company;
  const { cnpj: _dropped, ...rest } = company;
  return rest;
}

async function confirmByRegistry(company: FoundCompany, deps: CascadeDeps): Promise<FoundCompany> {
  try {
    const findCnpj = () => {
      const key = `${company.name}|${company.location?.city ?? company.city ?? ""}|${company.location?.state ?? company.state ?? ""}|${company.domain ?? ""}`;
      const memo = deps.memo?.cnpj;
      if (memo?.has(key)) return memo.get(key)!;
      const pending = deps.cnpj.find(
        {
          name: company.name,
          ...(company.location?.city || company.city
            ? { city: company.location?.city ?? company.city }
            : {}),
          ...(company.location?.state || company.state
            ? { state: company.location?.state ?? company.state }
            : {}),
          ...(company.domain ? { domain: company.domain } : {}),
        },
        deps.onCost,
      );
      memo?.set(key, pending);
      return pending;
    };

    const lookupRegistry = (cnpj: string) => {
      const memo = deps.memo?.registry;
      if (memo?.has(cnpj)) return memo.get(cnpj)!;
      const pending = deps.registry.lookup(cnpj);
      memo?.set(cnpj, pending);
      return pending;
    };

    const pageCnpj = company.cnpj && !isBoardTemplateCnpj(company.cnpj) ? company.cnpj : undefined;
    let cnpj = pageCnpj;
    let registry = cnpj ? await lookupRegistry(cnpj) : null;
    if (!registry || !sameCompany(company, registry)) {
      const found = await findCnpj();
      if (!found) return pageCnpj ? withoutUnconfirmedCnpj(company) : company;
      cnpj = found;
      registry = await lookupRegistry(cnpj);
      if (!registry || !sameCompany(company, registry)) {
        return pageCnpj ? withoutUnconfirmedCnpj(company) : company;
      }
    }
    if (!cnpj || !registry) return company;
    const regProfile = registryProfile(registry);
    const profile = {
      ...regProfile,
      ...Object.fromEntries(
        Object.entries(company.profile ?? {}).filter(([, v]) => v !== undefined),
      ),
    };
    let domain = company.domain;
    if (!domain && registry.email) {
      const emailDomain = registry.email.split("@")[1]?.trim().toLowerCase();
      const PUBLIC_WEBMAILS = new Set([
        "gmail.com",
        "hotmail.com",
        "outlook.com",
        "yahoo.com",
        "yahoo.com.br",
        "bol.com.br",
        "uol.com.br",
        "terra.com.br",
        "ig.com.br",
        "live.com",
        "icloud.com",
      ]);
      if (emailDomain && !PUBLIC_WEBMAILS.has(emailDomain)) {
        domain = emailDomain;
      }
    }

    return {
      ...company,
      ...(domain ? { domain } : {}),
      cnpj,
      profile,
      location: withRegistryAddress(company.location, registry),
      ...(registry.simples || registry.mei ? { taxRegime: "simples" as const } : {}),
    };
  } catch {
    return company;
  }
}

/**
 * A company read straight from its CNPJ: the registry's name (its trade name when it has one), main activity, address
 * and every fact the filters use. Company data only; the partners are counted, never named.
 */
export function candidateOfRegistry(cnpj: string, registry: CompanyRegistry) {
  return {
    name: titled(registry.tradeName) ?? titled(registry.legalName) ?? registry.legalName,
    cnpj,
    ...(registry.mainActivity ? { segment: registry.mainActivity } : {}),
    ...(registry.simples || registry.mei ? { taxRegime: "simples" as const } : {}),
    location: withRegistryAddress({}, registry) ?? {},
    profile: {
      ...(registry.phone ? { phone: registry.phone } : {}),
      ...registryProfile(registry),
    },
  };
}

/** Runs the second step over many companies, a few at a time, so a search does not wait for one lookup after another. */
export async function enrichAll(
  companies: FoundCompany[],
  deps: CascadeDeps,
  concurrency = 4,
): Promise<FoundCompany[]> {
  const out: FoundCompany[] = new Array(companies.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, companies.length) }, async () => {
      while (next < companies.length) {
        const index = next++;
        out[index] = await enrichFromRegistry(companies[index] as FoundCompany, deps);
      }
    }),
  );
  return out;
}
