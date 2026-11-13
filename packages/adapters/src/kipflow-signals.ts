import { createHash } from "node:crypto";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import { COMPANY_DATA_CHECK_PRICE_BRL } from "@althius/core/signal-catalog";
import { EnrichmentCallError } from "./enrichment.js";
import { kipflowCall } from "./kipflow-client.js";
import type {
  CallTag,
  SignalCollectorProvider,
  SignalEvidence,
  SignalTarget,
  SourceResult,
} from "./treg-signal-collector.js";

/** The sources this collector reads: one paid check of a company, by its CNPJ. */
export const COMPANY_DATA_SOURCES = ["lawsuits", "debts", "perdcomp", "pat", "fleet"] as const;
export type CompanyDataSource = (typeof COMPANY_DATA_SOURCES)[number];

export const isCompanyDataSource = (source: SignalSourceId): source is CompanyDataSource =>
  (COMPANY_DATA_SOURCES as readonly string[]).includes(source);

/** The most lawsuits listed in one answer: the price is by the check, so the longest list is asked. */
const LAWSUITS_LISTED = 100;

type Row = Record<string, unknown>;

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const rowsOf = (list: unknown[]): Row[] =>
  list.flatMap((item) => {
    const row = record(item);
    return row ? [row] : [];
  });

/** The first list an answer holds, whatever the service named it. */
function listIn(data: unknown): Row[] {
  if (Array.isArray(data)) return rowsOf(data);
  const object = record(data);
  if (!object) return [];
  for (const value of Object.values(object)) {
    if (Array.isArray(value) && rowsOf(value).length > 0) return rowsOf(value);
  }
  return [];
}

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})/;

/** The latest date any field of the items names as a date, or null. */
function latestDate(items: Row[], field: RegExp = /date|data/i): string | null {
  let latest: string | null = null;
  for (const item of items) {
    for (const [name, value] of Object.entries(item)) {
      if (!field.test(name) || typeof value !== "string") continue;
      const day = ISO_DATE.exec(value)?.[1];
      if (day && (!latest || day > latest)) latest = day;
    }
  }
  return latest;
}

/** The sum of a field, whose name fits, over the items (reais), or null when no item has one. */
function sumOf(items: Row[], field: RegExp): number | null {
  let total = 0;
  let any = false;
  for (const item of items) {
    for (const [name, value] of Object.entries(item)) {
      if (field.test(name) && typeof value === "number" && Number.isFinite(value)) {
        total += value;
        any = true;
      }
    }
  }
  return any ? total : null;
}

const reais = (value: number) =>
  `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** One piece of evidence for a check that found something, or none when it found nothing. */
function evidence(
  sourceId: CompanyDataSource,
  cnpj: string,
  input: { title: string; snippet: string; count: number; latest: string | null },
): SignalEvidence[] {
  if (input.count === 0) return [];
  return [
    {
      sourceId,
      url: null,
      title: input.title,
      snippet: input.snippet.slice(0, 500),
      publishedAt: input.latest ? `${input.latest}T00:00:00.000Z` : null,
      // The same answer on a later check is not new; one more item or a newer one is.
      dedupeKey: createHash("sha256")
        .update(`${sourceId}:${cnpj}:${input.count}:${input.latest ?? ""}`)
        .digest("hex")
        .slice(0, 32),
      confidence: 0.9,
    },
  ];
}

/** The text of a field of a case, in upper case. */
const upperText = (value: unknown) => (typeof value === "string" ? value.trim().toUpperCase() : "");

/**
 * The lawsuits of a company as one piece of evidence: how many, on which side, in which areas, how many are still going
 * and what the claims add up to. The side is the one of the party that carries the company's CNPJ root. The service
 * lists at most 100 cases, so a full list says "at least".
 */
function lawsuitsEvidence(
  cnpj: string,
  data: unknown,
  items: Row[],
  latest: string | null,
): SignalEvidence[] {
  const root = cnpj.slice(0, 8);
  let plaintiff = 0;
  let defendant = 0;
  let going = 0;
  let claims = 0;
  let anyClaim = false;
  const areas = new Map<string, number>();
  for (const item of items) {
    const parties = Array.isArray(item.parties) ? rowsOf(item.parties) : [];
    const own = parties.find(
      (party) =>
        String(party.cnpj_raiz ?? "") === root || String(party.cnpj ?? "").startsWith(root),
    );
    const side = upperText(own?.side);
    if (side === "ATIVO") plaintiff += 1;
    else if (side === "PASSIVO") defendant += 1;
    const claim = record(item.claim_value)?.valor;
    if (typeof claim === "number" && Number.isFinite(claim)) {
      claims += claim;
      anyClaim = true;
    }
    if (!record(item.provider_status)?.data_arquivamento) going += 1;
    const area = typeof item.area === "string" ? item.area.trim() : "";
    if (area) areas.set(area, (areas.get(area) ?? 0) + 1);
  }
  const returned = Number(record(data)?.returned);
  const count = Number.isFinite(returned) && returned > items.length ? returned : items.length;
  const topAreas = [...areas.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => `${name} ${n}`);
  const sides = [
    plaintiff ? `${plaintiff} como autora` : "",
    defendant ? `${defendant} como ré` : "",
  ].filter(Boolean);
  const since = latest
    ? `, o mais recente distribuído em ${latest.split("-").reverse().join("/")}`
    : "";
  return evidence("lawsuits", cnpj, {
    title: "Processos judiciais",
    snippet: `${count >= LAWSUITS_LISTED ? "Pelo menos " : ""}${plural(count, "processo", "processos")} como parte${
      sides.length > 0 ? ` (${sides.join(", ")})` : ""
    }${since}; ${going} sem arquivamento${topAreas.length > 0 ? `; áreas: ${topAreas.join(", ")}` : ""}${
      anyClaim ? `; valor somado das causas ${reais(claims)}` : ""
    }.`,
    count,
    latest,
  });
}

/** What each check asks of the service and how its answer reads as evidence. */
export function companyDataEvidence(
  source: CompanyDataSource,
  cnpj: string,
  data: unknown,
): SignalEvidence[] {
  const items = listIn(data);
  const latest = latestDate(items);
  const since = latest ? `, o mais recente em ${latest.split("-").reverse().join("/")}` : "";
  switch (source) {
    case "lawsuits":
      // Only the dates the case was distributed or filed on: the others are when the service processed it.
      return lawsuitsEvidence(cnpj, data, items, latestDate(items, /^(distribution|filing)_date$/));
    case "debts": {
      // The answer carries its own summary; the list of debts may be empty while it says how many there are.
      const summary = record(record(data)?.summary);
      const count = typeof summary?.count === "number" ? summary.count : items.length;
      const total =
        typeof summary?.total === "number" ? summary.total : sumOf(items, /total|value|valor/i);
      return evidence(source, cnpj, {
        title: "Dívida ativa",
        snippet: `${plural(count, "inscrição em dívida", "inscrições em dívida")}${
          total !== null && total !== undefined ? `, no valor de ${reais(total)}` : ""
        }${since}.`,
        count,
        latest,
      });
    }
    case "perdcomp":
      return evidence(source, cnpj, {
        title: "Compensação de tributos",
        snippet: `${plural(items.length, "declaração", "declarações")} de compensação ou pedido de restituição enviados à Receita${since}.`,
        count: items.length,
        latest,
      });
    case "fleet": {
      // The totals of the fleet, with no vehicle listed: asking for them too is billed each.
      const total = Number(record(data)?.vehicle_count);
      const listed = record(data)?.by_type;
      const types = (Array.isArray(listed) ? listed : [])
        .map(record)
        .filter((item): item is Row => Boolean(item))
        .map((item) => ({ name: text(item.vehicle_type), count: Number(item.count) }))
        .filter((item) => item.name && Number.isFinite(item.count) && item.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);
      const count = Number.isFinite(total) && total > 0 ? total : 0;
      return evidence(source, cnpj, {
        title: "Frota de veículos",
        snippet: `${plural(count, "veículo", "veículos")} registrados no CNPJ${
          types.length > 0
            ? ` (${types.map((item) => `${item.name}: ${item.count}`).join(", ")})`
            : ""
        }.`,
        count,
        latest: null,
      });
    }
    case "pat": {
      const registered = Boolean(record(data)) && Object.keys(record(data) ?? {}).length > 0;
      return evidence(source, cnpj, {
        title: "Cadastro no PAT",
        snippet: "A empresa está cadastrada no Programa de Alimentação do Trabalhador.",
        count: registered ? 1 : 0,
        latest: null,
      });
    }
  }
}

/** The call a check makes for a company: its path, its query, and what the price list says it costs. */
export function companyDataCall(source: CompanyDataSource, cnpj: string) {
  switch (source) {
    case "lawsuits":
      return {
        path: `/v2/legal/parties/cnpj/${cnpj}`,
        query: { size: LAWSUITS_LISTED },
        referenceBrl: COMPANY_DATA_CHECK_PRICE_BRL.lawsuits,
      };
    case "debts":
      return {
        path: `/v2/companies/${cnpj}/debts`,
        query: {},
        referenceBrl: COMPANY_DATA_CHECK_PRICE_BRL.debts,
      };
    case "perdcomp":
      return {
        path: `/v2/companies/${cnpj}/perdcomp`,
        query: {},
        referenceBrl: COMPANY_DATA_CHECK_PRICE_BRL.perdcomp,
      };
    case "fleet":
      // No size: only the totals of the fleet are asked, since each vehicle listed is billed.
      return {
        path: `/v2/companies/${cnpj}/fleet`,
        query: {},
        referenceBrl: COMPANY_DATA_CHECK_PRICE_BRL.fleet,
      };
    case "pat":
      return {
        path: `/v2/companies/${cnpj}/pat`,
        query: {},
        referenceBrl: COMPANY_DATA_CHECK_PRICE_BRL.pat,
      };
  }
}

/**
 * Checks a company by its CNPJ in the platform's Brazilian company data: lawsuits it is a party to, active debt,
 * tax compensation filings and its registration in the meal-voucher program. Each call is billed by the service
 * whether or not it finds anything, so what it charged is told even for an empty answer. A company without a CNPJ is
 * not checked: no call is made.
 */
export class KipflowSignalCollector implements SignalCollectorProvider {
  constructor(
    private readonly options: {
      token: () => Promise<string | undefined>;
      fetcher?: typeof fetch;
    },
  ) {}

  async collect(
    target: SignalTarget,
    source: SignalSourceId,
    _tag: CallTag,
    onCost?: (costMicros: number) => void,
  ): Promise<SourceResult> {
    const miss = (error: string): SourceResult => ({
      sourceId: source,
      items: [],
      costMicros: 0,
      error,
    });
    if (!isCompanyDataSource(source)) return miss("This source is not one of the company data.");
    const cnpj = target.cnpj?.replace(/\D/g, "") ?? "";
    if (cnpj.length !== 14) return miss("The company's CNPJ is needed.");
    const token = await this.options.token();
    if (!token) return miss("not_configured");
    let costMicros = 0;
    const call = companyDataCall(source, cnpj);
    try {
      const data = await kipflowCall({
        token,
        path: call.path,
        query: call.query,
        // Charged on every answer that is not a miss: the price list stands in when the answer does not say.
        referenceBrl: call.referenceBrl,
        onCost: (micros) => {
          costMicros += micros;
          onCost?.(micros);
        },
        ...(this.options.fetcher ? { fetcher: this.options.fetcher } : {}),
      });
      return {
        sourceId: source,
        items: data === null ? [] : companyDataEvidence(source, cnpj, data),
        costMicros,
      };
    } catch (error) {
      return {
        sourceId: source,
        items: [],
        costMicros,
        error: error instanceof EnrichmentCallError ? error.kind : "unavailable",
      };
    }
  }
}
