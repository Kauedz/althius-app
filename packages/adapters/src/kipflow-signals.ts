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
export const COMPANY_DATA_SOURCES = ["lawsuits", "debts", "perdcomp", "pat"] as const;
export type CompanyDataSource = (typeof COMPANY_DATA_SOURCES)[number];

export const isCompanyDataSource = (source: SignalSourceId): source is CompanyDataSource =>
  (COMPANY_DATA_SOURCES as readonly string[]).includes(source);

/** The most lawsuits listed in one answer: the price is by the check, so only the size of the answer is chosen. */
const LAWSUITS_LISTED = 50;

type Row = Record<string, unknown>;

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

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
function latestDate(items: Row[]): string | null {
  let latest: string | null = null;
  for (const item of items) {
    for (const [name, value] of Object.entries(item)) {
      if (!/date|data/i.test(name) || typeof value !== "string") continue;
      const day = ISO_DATE.exec(value)?.[1];
      if (day && (!latest || day > latest)) latest = day;
    }
  }
  return latest;
}

/** How many items have a field, whose name fits, holding each of the values asked. */
function countByValue(items: Row[], field: RegExp, values: string[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(values.map((value) => [value, 0]));
  for (const item of items) {
    for (const [name, value] of Object.entries(item)) {
      if (!field.test(name) || typeof value !== "string") continue;
      const found = values.find((wanted) => wanted === value.trim().toUpperCase());
      if (found) counts[found] = (counts[found] ?? 0) + 1;
    }
  }
  return counts;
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
    case "lawsuits": {
      const sides = countByValue(items, /side|polo|party/i, ["ATIVO", "PASSIVO"]);
      const claim = sumOf(items, /claim.*value|valor.*causa|value/i);
      const detail = [
        sides.ATIVO ? `${sides.ATIVO} como autora` : "",
        sides.PASSIVO ? `${sides.PASSIVO} como ré` : "",
      ].filter(Boolean);
      return evidence(source, cnpj, {
        title: "Processos judiciais",
        snippet: `${plural(items.length, "processo", "processos")} como parte${
          detail.length > 0 ? ` (${detail.join(", ")})` : ""
        }${since}${claim !== null ? `; valor somado das causas ${reais(claim)}` : ""}.`,
        count: items.length,
        latest,
      });
    }
    case "debts": {
      const total = sumOf(items, /total|value|valor/i);
      return evidence(source, cnpj, {
        title: "Dívida ativa",
        snippet: `${plural(items.length, "inscrição em dívida", "inscrições em dívida")}${
          total !== null ? `, no valor de ${reais(total)}` : ""
        }${since}.`,
        count: items.length,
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
