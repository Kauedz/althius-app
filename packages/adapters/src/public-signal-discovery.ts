import type { DiscoveryCriteria } from "@althius/contracts";
import { segmentCnaes } from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type { CnpjBaseResult, PrismaClient } from "@althius/db";
import { companyOfBase } from "./cnpj-base.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import { fitsRegistry } from "./discovery-provider.js";

/** Public sources, read without a key: they are free and need no vendor. */
const PNCP_CONTRACTS = "https://pncp.gov.br/api/consulta/v1/contratos";
const BNDES_SEARCH = "https://dadosabertos.bndes.gov.br/api/3/action/datastore_search";
/** BNDES's open data: its direct operations, and the indirect ones its partner banks lend. */
const BNDES_OPERATIONS = [
  {
    resource: "6f56b78c-510f-44b6-8274-78a5b7e931f4",
    cnpj: "cnpj",
    value: "valor_contratado_reais",
  },
  {
    resource: "612faa0b-b6be-4b2c-9317-da5dc2c0b901",
    cnpj: "cpf_cnpj",
    value: "valor_da_operacao_em_reais",
  },
] as const;

const PNCP_PAGE = 500;
const PNCP_PAGES = 4;
const PNCP_PAGES_FILTERED = 10;
const BNDES_ROWS = 500;
const DAY_MS = 86_400_000;

type RegistryDb = Pick<PrismaClient, "$queryRaw">;

async function enrichBatchFromCnpjBase(
  prisma: RegistryDb | undefined,
  companies: FoundCompany[],
  criteria: DiscoveryCriteria,
): Promise<FoundCompany[]> {
  if (!prisma || companies.length === 0) return companies;
  const cnpjs = [
    ...new Set(
      companies.map((c) => c.cnpj?.replace(/\D/g, "")).filter((c): c is string => Boolean(c)),
    ),
  ];
  if (cnpjs.length === 0) return companies;
  let rows: CnpjBaseResult[] = [];
  try {
    rows = await prisma.$queryRaw<CnpjBaseResult[]>`
      SELECT e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae", e."secondaryCnaes",
        e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
        e."postalCode", e."phone", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"
      FROM "cnpj_establishments" e
      JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
      LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
      WHERE e."cnpj" = ANY(${cnpjs}::text[])`;
  } catch {
    return companies;
  }
  const byCnpj = new Map(rows.map((r) => [r.cnpj, r]));
  const segCnaes = !criteria.cnaes?.length ? [...segmentCnaes(criteria.segment)] : [];
  const effective: DiscoveryCriteria =
    segCnaes.length > 0 ? { ...criteria, cnaes: segCnaes } : criteria;
  return companies
    .map((company) => {
      const row = company.cnpj ? byCnpj.get(company.cnpj) : undefined;
      if (!row) return company;
      const base = companyOfBase(row, company.evidence?.typeId);
      return {
        ...base,
        ...(company.name ? { name: company.name } : {}),
        ...(company.domain ? { domain: company.domain } : {}),
        ...(company.evidence ? { evidence: company.evidence } : {}),
      };
    })
    .filter((company) => fitsRegistry(company, effective));
}

type Row = Record<string, unknown>;

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** A registry's capitals read as a name: "ARROZEIRA ALFA LTDA" as "Arrozeira Alfa Ltda". */
const titled = (value: string | undefined) =>
  value
    ?.toLocaleLowerCase("pt-BR")
    .replace(
      /(^|\s)(\p{L})/gu,
      (_, space: string, letter: string) => `${space}${letter.toLocaleUpperCase("pt-BR")}`,
    );

const cnpjOf = (value: unknown) => {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length === 14 ? digits : undefined;
};

const ymd = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");
const isoDay = (value: unknown) => {
  const day = text(value)?.slice(0, 10);
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00.000Z` : undefined;
};

function windowOf(criteria: DiscoveryCriteria, source: "tenders" | "bndes"): number {
  const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
  return recipe?.source === source ? recipe.withinDays : 30;
}

async function readJson(fetcher: typeof fetch, url: string): Promise<Row> {
  const response = await fetcher(url, { headers: { accept: "application/json" } });
  // 204 is how the portal says a page is empty.
  if (response.status === 204) return {};
  if (!response.ok) {
    throw Object.assign(new Error(`The public source answered ${response.status}.`), {
      status: response.status,
    });
  }
  return (await response.json()) as Row;
}

/**
 * Companies that signed public contracts lately, read from the national procurement portal (PNCP): one company per
 * supplier, newest contract first, with the contract's object as the reason. The registry step of the search then
 * reads each one's place and facts, so the place and registry filters apply after it.
 */
export class PncpTenderDiscovery implements DiscoveryProvider {
  readonly name = "public_tenders";
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;
  private readonly prisma?: RegistryDb;

  constructor(options: { fetcher?: typeof fetch; now?: () => Date; prisma?: RegistryDb } = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.prisma = options.prisma;
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: { deadlineMs?: number },
  ): Promise<FoundCompany[]> {
    const now = this.now();
    const from = new Date(now.getTime() - windowOf(criteria, "tenders") * DAY_MS);
    const hasNarrowFilter = Boolean(
      criteria.state ||
        criteria.city ||
        criteria.cities?.length ||
        criteria.cnaes?.length ||
        criteria.segment ||
        criteria.sizes?.length ||
        criteria.capitalMin !== undefined ||
        criteria.branch,
    );
    const maxPages = hasNarrowFilter ? PNCP_PAGES_FILTERED : PNCP_PAGES;
    const deadline = scope?.deadlineMs ? Date.now() + scope.deadlineMs : undefined;
    // Collect a deep pool when filtered by place/CNAE so national contracts don't crowd out the target state/sector.
    const poolTarget = hasNarrowFilter ? Math.max(limit * 30, 300) : limit * 3;
    const bySupplier = new Map<string, FoundCompany>();
    let returned = 0;
    for (let page = 1; page <= maxPages && bySupplier.size < poolTarget; page += 1) {
      if (deadline && Date.now() >= deadline) break;
      const query = new URLSearchParams({
        dataInicial: ymd(from),
        dataFinal: ymd(now),
        pagina: String(page),
        tamanhoPagina: String(PNCP_PAGE),
      });
      const answer = await readJson(this.fetcher, `${PNCP_CONTRACTS}?${query}`);
      const rows = Array.isArray(answer.data) ? (answer.data as Row[]) : [];
      returned += rows.length;
      for (const row of rows) {
        const cnpj = row.tipoPessoa === "PJ" ? cnpjOf(row.niFornecedor) : undefined;
        const name = titled(text(row.nomeRazaoSocialFornecedor));
        if (!cnpj || !name || bySupplier.has(cnpj.slice(0, 8))) continue;
        const organ = cnpjOf((row.orgaoEntidade as Row | undefined)?.cnpj);
        const object = text(row.objetoContrato);
        bySupplier.set(cnpj.slice(0, 8), {
          name,
          cnpj,
          country: "BR",
          evidence: {
            typeId: criteria.signal ?? "licitacoes",
            phrase: (object ?? "Contrato público").slice(0, 300),
            source: "PNCP",
            ...(organ && row.anoContrato && row.sequencialContrato
              ? {
                  url: `https://pncp.gov.br/app/contratos/${organ}/${row.anoContrato}/${row.sequencialContrato}`,
                }
              : {}),
            ...(isoDay(row.dataAssinatura) ? { publishedAt: isoDay(row.dataAssinatura) } : {}),
          },
        });
      }
      if (rows.length < PNCP_PAGE) break;
    }
    const pool = [...bySupplier.values()];
    const enriched = await enrichBatchFromCnpjBase(this.prisma, pool, criteria);
    const found = enriched.slice(0, limit * 3);
    onStats?.({ returned, named: bySupplier.size, inPlace: found.length });
    return found;
  }
}

/**
 * Companies BNDES financed lately, from its open data: its direct operations and the indirect ones its partner banks
 * lend, in the state asked, newest first, companies only (an individual's operation is left out).
 */
export class BndesDiscovery implements DiscoveryProvider {
  readonly name = "public_financing";
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;
  private readonly prisma?: RegistryDb;

  constructor(options: { fetcher?: typeof fetch; now?: () => Date; prisma?: RegistryDb } = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.prisma = options.prisma;
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: { deadlineMs?: number },
  ): Promise<FoundCompany[]> {
    const cutoff = new Date(this.now().getTime() - windowOf(criteria, "bndes") * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const operations: { row: Row; cnpj: string; value: number | undefined }[] = [];
    let returned = 0;
    const deadline = scope?.deadlineMs ? Date.now() + scope.deadlineMs : undefined;
    for (const source of BNDES_OPERATIONS) {
      if (deadline && Date.now() >= deadline) break;
      const query = new URLSearchParams({
        resource_id: source.resource,
        sort: "data_da_contratacao desc",
        limit: String(BNDES_ROWS),
        ...(criteria.state ? { filters: JSON.stringify({ uf: criteria.state }) } : {}),
      });
      const answer = await readJson(this.fetcher, `${BNDES_SEARCH}?${query}`);
      const records = ((answer.result as Row | undefined)?.records ?? []) as Row[];
      returned += records.length;
      for (const row of records) {
        const cnpj = cnpjOf(row[source.cnpj]);
        const day = text(row.data_da_contratacao)?.slice(0, 10);
        if (!cnpj || !day || day < cutoff) continue;
        const value = Number(row[source.value]);
        operations.push({ row, cnpj, value: Number.isFinite(value) ? value : undefined });
      }
    }
    operations.sort((a, b) =>
      String(b.row.data_da_contratacao).localeCompare(String(a.row.data_da_contratacao)),
    );
    const byCompany = new Map<string, FoundCompany>();
    for (const { row, cnpj, value } of operations) {
      const name = titled(text(row.cliente));
      if (!name || byCompany.has(cnpj.slice(0, 8))) continue;
      const city = titled(text(row.municipio));
      const state = text(row.uf);
      const product = text(row.produto) ?? "Financiamento BNDES";
      byCompany.set(cnpj.slice(0, 8), {
        name,
        cnpj,
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        country: "BR",
        location: { ...(city ? { city } : {}), ...(state ? { state } : {}) },
        evidence: {
          typeId: criteria.signal ?? "financiamento-bndes-finep",
          phrase:
            value !== undefined
              ? `${product}: R$ ${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`
              : product,
          source: "BNDES",
          ...(isoDay(row.data_da_contratacao)
            ? { publishedAt: isoDay(row.data_da_contratacao) }
            : {}),
        },
      });
    }
    const enriched = await enrichBatchFromCnpjBase(this.prisma, [...byCompany.values()], criteria);
    const found = enriched.slice(0, limit * 3);
    onStats?.({ returned, named: byCompany.size, inPlace: found.length });
    return found;
  }
}
