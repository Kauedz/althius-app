import { createHash } from "node:crypto";
import type { PrismaClient } from "@althius/db";
import { formatCnpj } from "./company-search-variants.js";
import type { SignalEvidence, SourceResult } from "./treg-signal-collector.js";

const PNCP_CONTRACTS_API = "https://pncp.gov.br/api/consulta/v1/contratos";
const PNCP_SEARCH_API = "https://pncp.gov.br/api/search/";
const BNDES_DATASTORE_API = "https://dadosabertos.bndes.gov.br/api/3/action/datastore_search";
const BNDES_RESOURCES = [
  {
    id: "6f56b78c-510f-44b6-8274-78a5b7e931f4",
    label: "BNDES Direto",
    cnpjField: "cnpj",
    valueField: "valor_contratado_reais",
  },
  {
    id: "612faa0b-b6be-4b2c-9317-da5dc2c0b901",
    label: "BNDES Indireto",
    cnpjField: "cpf_cnpj",
    valueField: "valor_da_operacao_em_reais",
  },
] as const;

const DAY_MS = 86_400_000;
const FETCH_TIMEOUT_MS = 12_000;
const PNCP_TIMEOUT_MS = 15_000;

function dedupeKey(sourceId: string, basis: string): string {
  return `${sourceId}:${createHash("sha256").update(basis.toLowerCase()).digest("hex").slice(0, 16)}`;
}

function cleanCnpj(value: string | null | undefined): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length === 14 ? digits : null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function formatBrl(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  return `R$ ${Math.round(value).toLocaleString("pt-BR")}`;
}

export interface NativeSignalCollectorResult extends SourceResult {
  queriesAttempted: string[];
  usefulFacts: string[];
}

/**
 * Dedicated zero-credit PNCP collector for `licitacoes` by exact company CNPJ.
 * Queries the official PNCP contracts API (capping the date span at 90d so the government API
 * responds reliably) and falls back to the fast PNCP search index when the consulta endpoint times out.
 */
export async function collectLicitacoesByCnpj(input: {
  cnpj: string | null | undefined;
  companyName: string;
  windowDays?: number;
  fetcher?: typeof fetch;
  now?: Date;
}): Promise<NativeSignalCollectorResult> {
  const digits = cleanCnpj(input.cnpj);
  if (!digits) {
    return {
      sourceId: "pncp-tenders",
      items: [],
      costMicros: 0,
      queriesAttempted: ["pncp:sem-cnpj"],
      usefulFacts: [],
      error: "CNPJ ausente na conta para consulta direta no PNCP.",
    };
  }
  const now = input.now ?? new Date();
  const days = Math.max(7, Math.min(90, input.windowDays ?? 90));
  const from = new Date(now.getTime() - days * DAY_MS);
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const query = new URLSearchParams({
    dataInicial: ymd(from),
    dataFinal: ymd(now),
    niFornecedor: digits,
    pagina: "1",
    tamanhoPagina: "10",
  });
  const url = `${PNCP_CONTRACTS_API}?${query.toString()}`;
  const fetcher = input.fetcher ?? fetch;
  const queriesAttempted = [`PNCP niFornecedor=${formatCnpj(digits)} (${ymd(from)}..${ymd(now)})`];

  const tryFastSearch = async (): Promise<NativeSignalCollectorResult | null> => {
    const searchQuery = new URLSearchParams({
      q: digits,
      tipos_documento: "contrato",
      pagina: "1",
      tam_pagina: "10",
    });
    const searchUrl = `${PNCP_SEARCH_API}?${searchQuery.toString()}`;
    queriesAttempted.push(`PNCP search q=${formatCnpj(digits)} (contratos)`);
    try {
      const res = await fetcher(searchUrl, {
        headers: {
          accept: "application/json",
          "user-agent": "Althius-RevenueOS/1.0",
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { items?: Array<Record<string, unknown>> };
      const rows = Array.isArray(payload.items) ? payload.items : [];
      const items: SignalEvidence[] = [];
      for (const row of rows.slice(0, 10)) {
        const titleText =
          typeof row.title === "string" && row.title.trim()
            ? row.title.trim()
            : typeof row.orgao_nome === "string" && row.orgao_nome.trim()
              ? `Contrato PNCP: ${row.orgao_nome.trim()}`
              : "Contrato público no PNCP";
        const desc = typeof row.description === "string" ? row.description.trim() : titleText;
        const publishedAt = isoDate(
          row.data_assinatura ?? row.data_publicacao_pncp ?? row.createdAt,
        );
        const rawPath = typeof row.item_url === "string" ? row.item_url.trim() : "";
        const itemUrl = rawPath
          ? rawPath.startsWith("http")
            ? rawPath
            : `https://pncp.gov.br/app${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`
          : null;
        items.push({
          sourceId: "pncp-tenders",
          url: itemUrl,
          title: titleText.slice(0, 220),
          snippet: desc.slice(0, 480),
          publishedAt,
          dedupeKey: dedupeKey("pncp-tenders", itemUrl ?? `${digits}:${publishedAt ?? ""}:${desc}`),
          confidence: 0.9,
        });
      }
      return {
        sourceId: "pncp-tenders",
        items,
        costMicros: 0,
        queriesAttempted,
        usefulFacts:
          items.length > 0
            ? [
                `${items.length} contrato(s) público(s) encontrados na busca PNCP para ${formatCnpj(digits)}.`,
              ]
            : [`Nenhum contrato público encontrado no PNCP para ${formatCnpj(digits)}.`],
      };
    } catch {
      return null;
    }
  };

  try {
    const res = await fetcher(url, {
      headers: {
        accept: "application/json",
        "user-agent": "Althius-RevenueOS/1.0",
      },
      signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
    });
    if (res.status === 204) {
      return {
        sourceId: "pncp-tenders",
        items: [],
        costMicros: 0,
        queriesAttempted,
        usefulFacts: [
          `Sem contratos públicos registrados no PNCP para ${formatCnpj(digits)} nos últimos ${days} dias.`,
        ],
      };
    }
    if (!res.ok) {
      const fallback = await tryFastSearch();
      if (fallback) return fallback;
      return {
        sourceId: "pncp-tenders",
        items: [],
        costMicros: 0,
        queriesAttempted,
        usefulFacts: [],
        error: `PNCP respondeu HTTP ${res.status}.`,
      };
    }
    const payload = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const rows = Array.isArray(payload.data) ? payload.data : [];
    const items: SignalEvidence[] = [];
    for (const row of rows.slice(0, 10)) {
      const organObj = (row.orgaoEntidade ?? {}) as Record<string, unknown>;
      const organCnpj = cleanCnpj(String(organObj.cnpj ?? ""));
      const organName =
        typeof organObj.razaoSocial === "string" ? organObj.razaoSocial.trim() : "Órgão público";
      const objeto =
        typeof row.objetoContrato === "string" && row.objetoContrato.trim()
          ? row.objetoContrato.trim()
          : "Contrato público assinado";
      const val = Number(row.valorGlobal ?? row.valorInicial ?? 0);
      const valLabel = formatBrl(val);
      const publishedAt = isoDate(row.dataAssinatura ?? row.dataPublicacaoPncp);
      const itemUrl =
        organCnpj && row.anoContrato && row.sequencialContrato
          ? `https://pncp.gov.br/app/contratos/${organCnpj}/${row.anoContrato}/${row.sequencialContrato}`
          : null;
      const snippet = [organName, valLabel, objeto].filter(Boolean).join(" · ").slice(0, 480);
      items.push({
        sourceId: "pncp-tenders",
        url: itemUrl,
        title: `Contrato PNCP: ${organName}${valLabel ? ` (${valLabel})` : ""}`.slice(0, 220),
        snippet,
        publishedAt,
        dedupeKey: dedupeKey("pncp-tenders", itemUrl ?? `${digits}:${publishedAt ?? ""}:${objeto}`),
        confidence: 0.95,
      });
    }
    return {
      sourceId: "pncp-tenders",
      items,
      costMicros: 0,
      queriesAttempted,
      usefulFacts:
        items.length > 0
          ? [`${items.length} contrato(s) público(s) no PNCP nos últimos ${days} dias.`]
          : [
              `Nenhum contrato público encontrado no PNCP para ${formatCnpj(digits)} nos últimos ${days} dias.`,
            ],
    };
  } catch (error) {
    const fallback = await tryFastSearch();
    if (fallback) return fallback;
    return {
      sourceId: "pncp-tenders",
      items: [],
      costMicros: 0,
      queriesAttempted,
      usefulFacts: [],
      error: error instanceof Error ? error.message : "Falha ao consultar PNCP.",
    };
  }
}

/**
 * Dedicated zero-credit BNDES open-data collector for `financiamento-bndes-finep` by exact CNPJ.
 */
export async function collectBndesByCnpj(input: {
  cnpj: string | null | undefined;
  companyName: string;
  windowDays?: number;
  fetcher?: typeof fetch;
  now?: Date;
}): Promise<NativeSignalCollectorResult> {
  const digits = cleanCnpj(input.cnpj);
  if (!digits) {
    return {
      sourceId: "bndes-operations",
      items: [],
      costMicros: 0,
      queriesAttempted: ["bndes:sem-cnpj"],
      usefulFacts: [],
      error: "CNPJ ausente na conta para consulta direta nos dados abertos do BNDES.",
    };
  }
  const formatted = formatCnpj(digits);
  const fetcher = input.fetcher ?? fetch;
  const queriesAttempted: string[] = [];
  const items: SignalEvidence[] = [];
  let hadError: string | undefined;

  for (const resource of BNDES_RESOURCES) {
    const query = new URLSearchParams({
      resource_id: resource.id,
      q: formatted,
      sort: "data_da_contratacao desc",
      limit: "10",
    });
    queriesAttempted.push(`${resource.label} q=${formatted}`);
    try {
      const res = await fetcher(`${BNDES_DATASTORE_API}?${query.toString()}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        hadError = `BNDES respondeu HTTP ${res.status}.`;
        continue;
      }
      const payload = (await res.json()) as {
        result?: { records?: Array<Record<string, unknown>> };
      };
      const records = Array.isArray(payload.result?.records) ? payload.result.records : [];
      for (const row of records) {
        const rowCnpj = cleanCnpj(String(row[resource.cnpjField] ?? ""));
        if (rowCnpj !== digits) continue;
        const publishedAt = isoDate(row.data_da_contratacao);
        const value = Number(row[resource.valueField] ?? 0);
        const valLabel = formatBrl(value);
        const product =
          typeof row.produto === "string" && row.produto.trim()
            ? row.produto.trim()
            : typeof row.modalidade_de_apoio === "string"
              ? row.modalidade_de_apoio.trim()
              : resource.label;
        const desc =
          typeof row.descricao_do_projeto === "string" && row.descricao_do_projeto.trim()
            ? row.descricao_do_projeto.trim()
            : product;
        items.push({
          sourceId: "bndes-operations",
          url: "https://dadosabertos.bndes.gov.br/",
          title: `Financiamento ${resource.label}${valLabel ? ` (${valLabel})` : ""}`.slice(0, 220),
          snippet: [product, valLabel, desc].filter(Boolean).join(" · ").slice(0, 480),
          publishedAt,
          dedupeKey: dedupeKey(
            "bndes-operations",
            `${digits}:${resource.id}:${publishedAt ?? ""}:${Math.round(value)}`,
          ),
          confidence: 0.95,
        });
      }
    } catch (error) {
      hadError = error instanceof Error ? error.message : "Falha ao consultar BNDES.";
    }
  }

  return {
    sourceId: "bndes-operations",
    items,
    costMicros: 0,
    queriesAttempted,
    usefulFacts:
      items.length > 0
        ? [`${items.length} operação(ões) localizada(s) nos dados abertos do BNDES.`]
        : [`Nenhuma operação encontrada nos dados abertos do BNDES para ${formatted}.`],
    ...(items.length === 0 && hadError ? { error: hadError } : {}),
  };
}

type ReceitaRow = {
  cnpj: string;
  root: string;
  tradeName: string | null;
  legalName: string | null;
  openedAt: Date | string | null;
  situation: string | null;
  mainCnae: string | null;
  size: string | null;
  capital: number | string | null;
  simples: boolean | null;
  mei: boolean | null;
  cityName: string | null;
  state: string | null;
  branchCount: number | string | null;
};

/**
 * Dedicated zero-credit local Receita Federal collector for `registro`.
 * Reads `cnpj_establishments`, `cnpj_companies`, and branch counts directly from Postgres
 * so the bot always knows exact capital, porte, opening date, branches, and registry facts.
 */
export async function collectRegistroFromReceita(input: {
  prisma: Partial<Pick<PrismaClient, "$queryRaw">>;
  cnpj: string | null | undefined;
  companyName: string;
  now?: Date;
}): Promise<NativeSignalCollectorResult> {
  const digits = cleanCnpj(input.cnpj);
  if (!digits) {
    return {
      sourceId: "receita-registry",
      items: [],
      costMicros: 0,
      queriesAttempted: ["receita_local:sem-cnpj"],
      usefulFacts: [],
      error: "CNPJ ausente na conta para consulta na base local da Receita Federal.",
    };
  }
  if (typeof input.prisma.$queryRaw !== "function") {
    return {
      sourceId: "receita-registry",
      items: [],
      costMicros: 0,
      queriesAttempted: [`receita_local:${formatCnpj(digits)}`],
      usefulFacts: [],
      error: "Base local da Receita indisponível neste contexto.",
    };
  }
  const queriesAttempted = [`receita_local:cnpj=${formatCnpj(digits)}`];
  try {
    const rows = await input.prisma.$queryRaw<ReceitaRow[]>`
      SELECT
        e."cnpj",
        e."root",
        e."tradeName",
        c."legalName",
        e."openedAt",
        e."situation",
        e."mainCnae",
        c."size",
        c."capital",
        c."simples",
        c."mei",
        ci."name" AS "cityName",
        e."state",
        (SELECT COUNT(*)::int FROM "cnpj_establishments" b WHERE b."root" = e."root" AND b."situation" = '02') AS "branchCount"
      FROM "cnpj_establishments" e
      LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
      LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
      WHERE e."cnpj" = ${digits}
      LIMIT 1`;
    const row = rows[0];
    if (!row) {
      return {
        sourceId: "receita-registry",
        items: [],
        costMicros: 0,
        queriesAttempted,
        usefulFacts: [`CNPJ ${formatCnpj(digits)} não encontrado na base local da Receita.`],
      };
    }
    const now = input.now ?? new Date();
    const openedDate = row.openedAt ? new Date(row.openedAt) : null;
    const openedIso =
      openedDate && Number.isFinite(openedDate.getTime())
        ? openedDate.toISOString().slice(0, 10)
        : null;
    const capitalNum = Number(row.capital ?? 0);
    const branches = Number(row.branchCount ?? 1);
    const usefulFacts: string[] = [];
    if (row.tradeName) usefulFacts.push(`Nome fantasia: ${row.tradeName}`);
    if (row.size) usefulFacts.push(`Porte: ${row.size}`);
    if (capitalNum > 0) usefulFacts.push(`Capital social: ${formatBrl(capitalNum)}`);
    if (row.mainCnae) usefulFacts.push(`CNAE principal: ${row.mainCnae}`);
    if (row.cityName || row.state) {
      usefulFacts.push(`Localização: ${[row.cityName, row.state].filter(Boolean).join("/")}`);
    }
    if (openedIso) usefulFacts.push(`Abertura: ${openedIso}`);
    if (branches > 1) usefulFacts.push(`Estabelecimentos ativos no grupo: ${branches}`);

    const items: SignalEvidence[] = [];
    if (openedDate && Number.isFinite(openedDate.getTime())) {
      const ageDays = Math.floor((now.getTime() - openedDate.getTime()) / DAY_MS);
      if (ageDays <= 180) {
        items.push({
          sourceId: "receita-registry",
          url: null,
          title: `Empresa aberta recentemente (${openedIso})`,
          snippet: usefulFacts.join(" · ").slice(0, 480),
          publishedAt: openedIso,
          dedupeKey: dedupeKey("receita-registry", `${digits}:opened:${openedIso}`),
          confidence: 0.95,
        });
      }
    }
    if (branches >= 3) {
      items.push({
        sourceId: "receita-registry",
        url: null,
        title: `Estrutura multi-unidades (${branches} estabelecimentos ativos)`,
        snippet: usefulFacts.join(" · ").slice(0, 480),
        publishedAt: now.toISOString().slice(0, 10),
        dedupeKey: dedupeKey("receita-registry", `${digits}:branches:${branches}`),
        confidence: 0.85,
      });
    }

    return {
      sourceId: "receita-registry",
      items,
      costMicros: 0,
      queriesAttempted,
      usefulFacts,
    };
  } catch (error) {
    return {
      sourceId: "receita-registry",
      items: [],
      costMicros: 0,
      queriesAttempted,
      usefulFacts: [],
      error: error instanceof Error ? error.message : "Erro ao consultar base local da Receita.",
    };
  }
}

/**
 * Dedicated zero-credit internal CRM collector for `reengajamento`.
 * Reads `targetAccount`, `targetInteraction`, and `targetSequence` to detect dormant accounts,
 * overdue follow-ups, or unworked replies.
 */
export async function collectReengajamentoFromCrm(input: {
  prisma: Partial<Pick<PrismaClient, "targetAccount" | "targetInteraction" | "targetSequence">>;
  spaceId: string;
  accountId: string;
  now?: Date;
}): Promise<NativeSignalCollectorResult> {
  const now = input.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const queriesAttempted = [`crm_local:account=${input.accountId}`];
  const items: SignalEvidence[] = [];
  const usefulFacts: string[] = [];

  try {
    const [account, interactions, sequences] = await Promise.all([
      input.prisma.targetAccount?.findFirst?.({
        where: { id: input.accountId, spaceId: input.spaceId },
        select: {
          id: true,
          name: true,
          stage: true,
          nextStepAt: true,
          nextStepNote: true,
          updatedAt: true,
        },
      }),
      input.prisma.targetInteraction?.findMany?.({
        where: { spaceId: input.spaceId, accountId: input.accountId },
        orderBy: [{ occurredAt: "desc" }],
        take: 10,
        select: { id: true, kind: true, channel: true, note: true, occurredAt: true },
      }) ?? [],
      input.prisma.targetSequence?.findMany?.({
        where: { spaceId: input.spaceId, accountId: input.accountId },
        orderBy: [{ updatedAt: "desc" }],
        take: 5,
        select: { id: true, name: true, status: true, updatedAt: true },
      }) ?? [],
    ]);

    if (!account) {
      return {
        sourceId: "crm-history",
        items: [],
        costMicros: 0,
        queriesAttempted,
        usefulFacts: [],
        error: "Conta não encontrada no CRM local.",
      };
    }

    usefulFacts.push(`Estágio atual: ${account.stage}`);
    usefulFacts.push(`Interações registradas: ${interactions.length}`);
    usefulFacts.push(`Sequências vinculadas: ${sequences.length}`);

    if (account.nextStepAt && account.nextStepAt.getTime() < now.getTime()) {
      const overdueDays = Math.max(
        1,
        Math.floor((now.getTime() - account.nextStepAt.getTime()) / DAY_MS),
      );
      const dueIso = account.nextStepAt.toISOString().slice(0, 10);
      items.push({
        sourceId: "crm-history",
        url: null,
        title: `Próximo passo vencido há ${overdueDays} dia(s) (${dueIso})`,
        snippet: account.nextStepNote
          ? `Pendência: ${account.nextStepNote}`
          : `Conta ${account.name} tem follow-up vencido desde ${dueIso}.`,
        publishedAt: dueIso,
        dedupeKey: dedupeKey("crm-history", `${account.id}:overdue:${dueIso}`),
        confidence: 0.98,
      });
    }

    const latest = interactions[0];
    if (latest) {
      const daysSince = Math.floor((now.getTime() - latest.occurredAt.getTime()) / DAY_MS);
      const latestIso = latest.occurredAt.toISOString().slice(0, 10);
      const channelLabel = latest.channel ?? latest.kind;
      usefulFacts.push(
        `Última interação: ${channelLabel} (${latest.kind}) em ${latestIso} (${daysSince}d atrás)`,
      );
      if (latest.kind === "reply" && daysSince >= 1) {
        items.push({
          sourceId: "crm-history",
          url: null,
          title: `Resposta inbound sem retorno há ${daysSince} dia(s)`,
          snippet: `${channelLabel} recebido em ${latestIso}: ${(latest.note ?? "").slice(0, 260)}`,
          publishedAt: latestIso,
          dedupeKey: dedupeKey("crm-history", `${account.id}:inbound:${latest.id}`),
          confidence: 0.95,
        });
      } else if (daysSince >= 21 && account.stage !== "won" && account.stage !== "lost") {
        items.push({
          sourceId: "crm-history",
          url: null,
          title: `Conta sem contato há ${daysSince} dias (janela de reengajamento)`,
          snippet: `Último toque (${channelLabel}) em ${latestIso}. Estágio atual: ${account.stage}.`,
          publishedAt: todayIso,
          dedupeKey: dedupeKey(
            "crm-history",
            `${account.id}:dormant:${Math.floor(daysSince / 14)}`,
          ),
          confidence: 0.85,
        });
      }
    }

    return {
      sourceId: "crm-history",
      items,
      costMicros: 0,
      queriesAttempted,
      usefulFacts,
    };
  } catch (error) {
    return {
      sourceId: "crm-history",
      items: [],
      costMicros: 0,
      queriesAttempted,
      usefulFacts: [],
      error: error instanceof Error ? error.message : "Erro ao consultar histórico interno do CRM.",
    };
  }
}
