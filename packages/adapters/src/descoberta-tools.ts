import type {
  AddCandidateInput,
  CompanyBaseFilter,
  DescobertaCompany,
  MessageBlock,
} from "@althius/contracts";
import {
  CompanyBaseFilterSchema,
  DESCOBERTA_ADD_ACTION,
  DESCOBERTA_ADD_BATCH_MAX,
  DISCOVERY_CREDITS_PER_COMPANY,
  LGPD_TERM_VERSION,
  withReceitaContactMask,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  accountCnpjRoots,
  addCandidate,
  addReceitaDetailsToAccount,
  countDescoberta,
  DescobertaTimeoutError,
  getPlatformCredits,
  isLgpdCovered,
  knownCnpjRoots,
  memberCreditAllowance,
  refundPlatformCredits,
  searchDescoberta,
  sendCandidateToAccounts,
  spendPlatformCredits,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { companyBaseQueryOf } from "./descoberta-query.js";

const DEFAULT_SAMPLE_LIMIT = 5;
const MAX_SAMPLE_LIMIT = 10;
const LARGE_RESULT_THRESHOLD = 50;

export type DescobertaToolDeps = {
  prisma: PrismaClient;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  now?: (() => Date) | undefined;
};

type AppLinkBlock = Extract<MessageBlock, { kind: "app_link" }>;

/**
 * Accepts either a nested `filters` object or top-level filter fields directly from tool args,
 * validating against the same `CompanyBaseFilterSchema` used by the Descobrir screen.
 */
export function parseDescobertaFiltersFromArgs(
  args: Record<string, unknown>,
): { filters: CompanyBaseFilter } | { error: string } {
  const raw =
    args.filters && typeof args.filters === "object" && !Array.isArray(args.filters)
      ? (args.filters as Record<string, unknown>)
      : args;
  // Support common pt-BR/convenience aliases if a model passes them, while keeping canonical keys first.
  const candidate: Record<string, unknown> = { ...raw };
  if (
    candidate.uf !== undefined &&
    candidate.states === undefined &&
    candidate.state === undefined
  ) {
    if (Array.isArray(candidate.uf)) candidate.states = candidate.uf;
    else if (typeof candidate.uf === "string") candidate.state = candidate.uf;
  }
  if (candidate.cnae !== undefined && candidate.cnaes === undefined) {
    candidate.cnaes = Array.isArray(candidate.cnae) ? candidate.cnae : [candidate.cnae];
  }
  if (candidate.porte !== undefined && candidate.sizes === undefined) {
    candidate.sizes = Array.isArray(candidate.porte) ? candidate.porte : [candidate.porte];
  }
  if (candidate.municipio !== undefined && candidate.city === undefined) {
    candidate.city = candidate.municipio;
  }
  if (candidate.texto !== undefined && candidate.query === undefined) {
    candidate.query = candidate.texto;
  }
  const parsed = CompanyBaseFilterSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      error: parsed.error.issues
        .map((issue) =>
          issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
        )
        .join("; "),
    };
  }
  return { filters: parsed.data };
}

async function buildBaseQuery(
  prisma: PrismaClient,
  filters: CompanyBaseFilter,
  limit: number,
  spaceId: string,
) {
  const [known, accounts] = await Promise.all([
    filters.excludeKnown === true ? knownCnpjRoots(prisma, spaceId) : [],
    filters.hideAccounts === true ? accountCnpjRoots(prisma, spaceId) : [],
  ]);
  const knownRoots = [...new Set([...known, ...accounts])];
  return {
    ...companyBaseQueryOf(filters, { knownRoots, limit }),
    ...(filters.trafficBand ? { trafficBand: filters.trafficBand } : {}),
    ...(filters.techs ? { techs: filters.techs } : {}),
    ...(filters.hasWebsiteSignals === true ? { hasWebsiteSignals: true } : {}),
  };
}

function candidateOfBaseCompany(company: DescobertaCompany): AddCandidateInput {
  const name = (company.tradeName?.trim() || company.legalName?.trim() || company.cnpj).slice(
    0,
    200,
  );
  const website = company.website?.trim();
  let domain: string | undefined;
  if (website) {
    try {
      domain = new URL(website.includes("://") ? website : `https://${website}`).hostname.replace(
        /^www\./,
        "",
      );
    } catch {
      domain = undefined;
    }
  }
  return {
    name,
    cnpj: company.cnpj,
    ...(domain ? { domain } : {}),
    ...(company.cnaeText ? { segment: company.cnaeText.slice(0, 120) } : {}),
    location: {
      ...(company.street ? { street: company.street } : {}),
      ...(company.number ? { number: company.number } : {}),
      ...(company.district ? { district: company.district } : {}),
      ...(company.postalCode ? { postalCode: company.postalCode } : {}),
      city: company.city,
      state: company.state,
      country: "BR",
      ...(company.latitude !== null && company.longitude !== null
        ? { latitude: company.latitude, longitude: company.longitude }
        : {}),
    },
  };
}

function withCompanyLock<T>(
  prisma: PrismaClient,
  spaceId: string,
  root: string,
  run: () => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${`descoberta-add:${spaceId}:${root}`}, 0))::text AS "lock"
      `;
      return run();
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

/**
 * Searches the preloaded Federal Revenue (Receita Federal) company base with exact Descoberta filters.
 * Costs 0 credits. Returns the total count, a masked sample (default 5, max 10), normalized filters,
 * and current workspace credits so the agent can quote costs or open the filtered view.
 */
export async function descobertaSearchTool(
  deps: DescobertaToolDeps,
  input: {
    spaceId: string;
    args: Record<string, unknown>;
  },
) {
  const parsed = parseDescobertaFiltersFromArgs(input.args);
  if ("error" in parsed) return { error: parsed.error };
  const rawLimit = Number(input.args.limit ?? input.args.limite_amostra ?? DEFAULT_SAMPLE_LIMIT);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_SAMPLE_LIMIT, Math.floor(rawLimit)))
    : DEFAULT_SAMPLE_LIMIT;

  const query = await buildBaseQuery(deps.prisma, parsed.filters, limit, input.spaceId);
  const now = deps.now?.() ?? new Date();
  let page: Awaited<ReturnType<typeof searchDescoberta>>;
  let counted: Awaited<ReturnType<typeof countDescoberta>>;
  try {
    [page, counted] = await Promise.all([
      searchDescoberta(deps.prisma, query),
      countDescoberta(deps.prisma, query),
    ]);
  } catch (error) {
    if (error instanceof DescobertaTimeoutError) {
      return {
        error:
          "This search is too broad and timed out. Narrow it by state, city, CNAE or company size.",
      };
    }
    throw error;
  }

  const [inAccountRoots, space] = await Promise.all([
    accountCnpjRoots(deps.prisma, input.spaceId),
    deps.prisma.space.findUnique({
      where: { id: input.spaceId },
      select: { organizationId: true },
    }),
  ]);
  const inAccounts = new Set(inAccountRoots);
  const credits = space
    ? await getPlatformCredits(deps.prisma, space.organizationId, now).catch(() => null)
    : null;

  const sample = page.items.map((rawItem) => {
    const item = withReceitaContactMask(rawItem, inAccounts.has(rawItem.root));
    return {
      cnpj: item.cnpj,
      name: item.tradeName?.trim() || item.legalName?.trim() || item.cnpj,
      legalName: item.legalName,
      tradeName: item.tradeName,
      cnae: item.cnae,
      cnaeText: item.cnaeText,
      size: item.size,
      capital: item.capital,
      city: item.city,
      state: item.state,
      openedAt: item.openedAt,
      website: item.website,
      inAccounts: item.inAccounts,
    };
  });

  const totalKnown = counted.exact || counted.atLeast === true || counted.total > 0;
  const total = totalKnown ? counted.total : sample.length;
  const many = total > LARGE_RESULT_THRESHOLD;

  return {
    total,
    totalIsExact: counted.exact,
    ...(counted.atLeast ? { totalIsLowerBound: true } : {}),
    sampleCount: sample.length,
    sample,
    filters: parsed.filters,
    creditsPerCompany: DISCOVERY_CREDITS_PER_COMPANY,
    ...(credits ? { creditsAvailable: credits.balance.total } : {}),
    guidance: many
      ? `Found ${total}${counted.atLeast ? "+" : ""} companies. Do not dump a long list: report the total, show up to 5 examples, and offer to (a) open the Descobrir tab already filtered via open_app_view or (b) import N companies after quoting the credit cost with descoberta_estimate.`
      : "Offer to open the Descobrir tab with these filters (open_app_view) or import selected companies to Minhas Contas (descoberta_estimate then descoberta_add_to_accounts).",
  };
}

/**
 * Estimates credit cost to import N companies from the Receita base and compares with real workspace
 * balance and member monthly allowance. Costs 0 credits.
 */
export async function descobertaEstimateTool(
  deps: DescobertaToolDeps,
  input: {
    spaceId: string;
    userId: string;
    args: Record<string, unknown>;
  },
) {
  const rawQuantity = Number(
    input.args.quantity ??
      input.args.quantidade ??
      (Array.isArray(input.args.cnpjs) ? input.args.cnpjs.length : 10),
  );
  if (!Number.isFinite(rawQuantity) || rawQuantity < 1) {
    return { error: "quantity must be a positive integer." };
  }
  const quantity = Math.min(DESCOBERTA_ADD_BATCH_MAX, Math.floor(rawQuantity));
  const creditsRequired = quantity * DISCOVERY_CREDITS_PER_COMPANY;
  const now = deps.now?.() ?? new Date();

  const space = await deps.prisma.space.findUnique({
    where: { id: input.spaceId },
    select: { organizationId: true },
  });
  if (!space) return { error: "Space not found." };

  const [credits, allowance] = await Promise.all([
    getPlatformCredits(deps.prisma, space.organizationId, now),
    memberCreditAllowance(deps.prisma, { spaceId: input.spaceId, userId: input.userId }),
  ]);

  let eligibleCount: number | undefined;
  let eligibleIsLowerBound: boolean | undefined;
  let normalizedFilters: CompanyBaseFilter | undefined;
  if (input.args.filters && typeof input.args.filters === "object") {
    const parsed = parseDescobertaFiltersFromArgs(input.args);
    if ("error" in parsed) return { error: parsed.error };
    normalizedFilters = parsed.filters;
    const query = await buildBaseQuery(
      deps.prisma,
      { ...parsed.filters, hideAccounts: true },
      quantity,
      input.spaceId,
    );
    const counted = await countDescoberta(deps.prisma, query).catch(() => null);
    if (counted) {
      eligibleCount = counted.total;
      if (counted.atLeast) eligibleIsLowerBound = true;
    }
  }

  const fitsWorkspace = credits.balance.total >= creditsRequired;
  const fitsMember = allowance.remaining === null || allowance.remaining >= creditsRequired;

  return {
    quantity,
    creditsPerCompany: DISCOVERY_CREDITS_PER_COMPANY,
    creditsRequired,
    creditsAvailable: credits.balance.total,
    monthlyAllowance: credits.monthlyAllowance,
    resetsAt: credits.resetsAt.toISOString(),
    memberLimit: allowance.limit,
    memberRemaining: allowance.remaining,
    canAfford: fitsWorkspace && fitsMember,
    ...(!fitsWorkspace
      ? {
          shortfallReason: `Workspace has ${credits.balance.total} credits left, but importing ${quantity} companies costs ${creditsRequired}.`,
        }
      : !fitsMember
        ? {
            shortfallReason: `Your monthly member credit limit has ${allowance.remaining} credits left, below the ${creditsRequired} needed.`,
          }
        : {}),
    ...(eligibleCount !== undefined ? { eligibleCount } : {}),
    ...(eligibleIsLowerBound ? { eligibleIsLowerBound: true } : {}),
    ...(normalizedFilters ? { filters: normalizedFilters } : {}),
    note: "Companies already in Minhas Contas are skipped automatically and never charged.",
  };
}

/**
 * Returns the real platform credit balance for the workspace and the caller's monthly member allowance.
 */
export async function creditsBalanceTool(
  deps: DescobertaToolDeps,
  input: { spaceId: string; userId: string },
) {
  const now = deps.now?.() ?? new Date();
  const space = await deps.prisma.space.findUnique({
    where: { id: input.spaceId },
    select: { organizationId: true },
  });
  if (!space) return { error: "Space not found." };
  const [credits, allowance] = await Promise.all([
    getPlatformCredits(deps.prisma, space.organizationId, now),
    memberCreditAllowance(deps.prisma, { spaceId: input.spaceId, userId: input.userId }),
  ]);
  return {
    total: credits.balance.total,
    monthlyRemaining: credits.balance.monthlyRemaining,
    topUpRemaining: credits.balance.topup,
    monthlyAllowance: credits.monthlyAllowance,
    resetsAt: credits.resetsAt.toISOString(),
    memberLimit: allowance.limit,
    memberUsed: allowance.used,
    memberRemaining: allowance.remaining,
    creditsPerCompanyImport: DISCOVERY_CREDITS_PER_COMPANY,
  };
}

/**
 * Imports companies from the Receita base into Minhas Contas.
 * Spends 1 credit per newly added account and is ALWAYS gated by explicit spend confirmation in run-tool-gate.ts.
 */
export async function descobertaAddToAccountsTool(
  deps: DescobertaToolDeps,
  input: {
    spaceId: string;
    userId: string;
    botId: string;
    runId: string;
    args: Record<string, unknown>;
  },
) {
  const accepted = await isLgpdCovered(deps.prisma, {
    spaceId: input.spaceId,
    userId: input.userId,
    kind: "discovery_send",
    version: LGPD_TERM_VERSION,
  });
  if (!accepted) {
    return {
      error:
        "LGPD term acceptance is required before importing companies from the Receita base. Open Contas e contatos → Descobrir once to accept the term.",
      code: "LGPD_ACCEPTANCE_REQUIRED",
    };
  }

  const rawMax = Number(
    input.args.quantity ??
      input.args.quantidade ??
      input.args.max ??
      (Array.isArray(input.args.cnpjs) ? input.args.cnpjs.length : 10),
  );
  if (!Number.isFinite(rawMax) || rawMax < 1) {
    return { error: "quantity must be a positive integer." };
  }
  const max = Math.min(DESCOBERTA_ADD_BATCH_MAX, Math.floor(rawMax));

  const space = await deps.prisma.space.findUnique({
    where: { id: input.spaceId },
    select: { organizationId: true },
  });
  if (!space) return { error: "Space not found." };

  const rawCnpjs = Array.isArray(input.args.cnpjs)
    ? [
        ...new Set(
          input.args.cnpjs
            .map((value) => String(value ?? "").replace(/\D/g, ""))
            .filter((digits) => digits.length === 14),
        ),
      ].slice(0, max)
    : [];

  let companies: DescobertaCompany[];
  let missing = 0;

  if (rawCnpjs.length > 0) {
    const query = await buildBaseQuery(
      deps.prisma,
      { cnpjs: rawCnpjs },
      rawCnpjs.length,
      input.spaceId,
    );
    const page = await searchDescoberta(deps.prisma, query);
    const byCnpj = new Map(page.items.map((item) => [item.cnpj, item]));
    companies = rawCnpjs.flatMap((cnpj) => {
      const item = byCnpj.get(cnpj);
      return item ? [item] : [];
    });
    missing = rawCnpjs.length - companies.length;
  } else {
    const parsed = parseDescobertaFiltersFromArgs(input.args);
    if ("error" in parsed) return { error: parsed.error };
    if (Object.keys(parsed.filters).length === 0) {
      return { error: "Provide either cnpjs or at least one search filter before importing." };
    }
    const query = await buildBaseQuery(
      deps.prisma,
      { ...parsed.filters, hideAccounts: true },
      max,
      input.spaceId,
    );
    const page = await searchDescoberta(deps.prisma, query);
    companies = page.items.slice(0, max);
  }

  const accountRoots = new Set(await accountCnpjRoots(deps.prisma, input.spaceId));
  const now = deps.now?.() ?? new Date();
  let added = 0;
  let alreadyInAccounts = 0;
  let skipped = missing;
  let overQuota = 0;
  let outOfCredits = false;
  const addedAccounts: Array<{ accountId: string; cnpj: string; name: string }> = [];

  for (const company of companies) {
    if (accountRoots.has(company.root)) {
      alreadyInAccounts += 1;
      continue;
    }
    if (outOfCredits) {
      overQuota += 1;
      continue;
    }
    await withCompanyLock(deps.prisma, input.spaceId, company.root, async () => {
      const spent = await spendPlatformCredits(
        deps.prisma,
        {
          organizationId: space.organizationId,
          credits: DISCOVERY_CREDITS_PER_COMPANY,
          action: DESCOBERTA_ADD_ACTION,
          spaceId: input.spaceId,
          userId: input.userId,
          botId: input.botId,
          runId: input.runId,
          source: `descoberta-add:${input.spaceId}:${company.root}`,
        },
        now,
      );
      if (!spent.ok) {
        outOfCredits = true;
        overQuota += 1;
        return;
      }
      const giveBack = async () => {
        if (spent.entryId && !spent.reused) {
          await refundPlatformCredits(deps.prisma, spent.entryId);
        }
      };
      try {
        const proposed = await addCandidate(
          deps.prisma,
          input.spaceId,
          candidateOfBaseCompany(company),
          { source: "descoberta", createdByUserId: input.userId },
        );
        if ("error" in proposed) {
          await giveBack();
          skipped += 1;
          return;
        }
        if (proposed.result === "in_accounts") {
          await giveBack();
          alreadyInAccounts += 1;
          return;
        }
        const candidateId =
          proposed.result === "added" || proposed.result === "exists"
            ? proposed.candidate?.id
            : undefined;
        if (!candidateId) {
          await giveBack();
          skipped += 1;
          return;
        }
        const sent = await sendCandidateToAccounts(
          deps.prisma,
          input.spaceId,
          candidateId,
          input.userId,
        );
        if (sent.ok) {
          added += 1;
          accountRoots.add(company.root);
          addedAccounts.push({
            accountId: sent.value.accountId,
            cnpj: company.cnpj,
            name: company.tradeName?.trim() || company.legalName?.trim() || company.cnpj,
          });
          await addReceitaDetailsToAccount(deps.prisma, {
            spaceId: input.spaceId,
            accountId: sent.value.accountId,
            cnpj: company.cnpj,
            userId: input.userId,
          }).catch((error: unknown) => {
            getLogger().error("descoberta tool: Receita details not copied", error);
          });
        } else {
          await giveBack();
          skipped += 1;
        }
      } catch {
        await giveBack().catch(() => undefined);
        skipped += 1;
      }
    });
  }

  if (added > 0) await deps.onAccountChange?.(input.spaceId);
  const after = await getPlatformCredits(deps.prisma, space.organizationId, now);

  return {
    requested: companies.length + missing,
    added,
    alreadyInAccounts,
    skipped,
    overQuota,
    creditsSpent: added * DISCOVERY_CREDITS_PER_COMPANY,
    remainingCredits: after.balance.total,
    addedAccounts,
  };
}

/** The settings sections a link may open; "integrations" opens the connector store, where provider keys are saved. */
export const APP_SETTINGS_SECTIONS = [
  "general",
  "profile",
  "space",
  "models",
  "memory",
  "voice",
  "confirmations",
  "vault",
  "messaging",
  "notifications",
  "usage",
  "computer",
  "billing",
] as const;

const APP_VIEW_PATHS: Record<
  Exclude<AppLinkBlock["view"], "descoberta" | "account" | "settings">,
  string
> = {
  accounts: "/app/contas?tab=accounts",
  contacts: "/app/contas?tab=contacts",
  signals: "/app/sinais",
  sequences: "/app/sequencias",
  approvals: "/app/aprovacoes",
  memory: "/app/memoria",
  automations: "/app/automations",
};

const APP_VIEW_DEFAULT_LABELS: Record<AppLinkBlock["view"], string> = {
  descoberta: "Abrir Descobrir com filtros",
  accounts: "Abrir Minhas contas",
  account: "Abrir conta",
  contacts: "Abrir Contatos",
  signals: "Abrir Sinais",
  sequences: "Abrir Sequências",
  approvals: "Abrir Aprovações",
  memory: "Abrir Memória",
  automations: "Abrir Fluxos",
  settings: "Abrir configurações",
};

/** Encodes a validated CompanyBaseFilter into a compact base64url query parameter for `/app/contas?f=...`. */
export function encodeDescobertaUrlFilters(filters: CompanyBaseFilter): string {
  return Buffer.from(JSON.stringify(filters), "utf8").toString("base64url");
}

/** Builds a validated in-app navigation link block that the chat UI renders as a clickable action card. */
export function buildAppViewLink(
  args: Record<string, unknown>,
): { block: AppLinkBlock } | { error: string } {
  const rawView = String(args.view ?? args.aba ?? "descoberta")
    .trim()
    .toLowerCase();
  const viewAliases: Record<string, AppLinkBlock["view"]> = {
    descoberta: "descoberta",
    descobrir: "descoberta",
    discovery: "descoberta",
    accounts: "accounts",
    contas: "accounts",
    account: "account",
    conta: "account",
    contacts: "contacts",
    contatos: "contacts",
    signals: "signals",
    sinais: "signals",
    sequences: "sequences",
    sequencias: "sequences",
    approvals: "approvals",
    aprovacoes: "approvals",
    memory: "memory",
    memoria: "memory",
    automations: "automations",
    automacoes: "automations",
    workflows: "automations",
    fluxos: "automations",
    settings: "settings",
    configuracoes: "settings",
  };
  const view = viewAliases[rawView];
  if (!view) {
    return {
      error:
        "view must be one of: descoberta, accounts, account, contacts, signals, sequences, approvals, memory, automations, settings.",
    };
  }

  let path: string;
  if (view === "account") {
    const accountId = typeof args.accountId === "string" ? args.accountId.trim() : "";
    if (!accountId || !/^[a-zA-Z0-9_-]{4,80}$/.test(accountId)) {
      return { error: "accountId is required when view is 'account'." };
    }
    path = `/app/contas/${accountId}`;
  } else if (view === "descoberta") {
    const params = new URLSearchParams();
    const subtab = typeof args.subtab === "string" ? args.subtab.trim().toLowerCase() : "";
    if (["dashboard", "mapa", "empresas", "pessoas"].includes(subtab)) {
      params.set("subtab", subtab);
    }
    if (args.filters && typeof args.filters === "object" && !Array.isArray(args.filters)) {
      const parsed = parseDescobertaFiltersFromArgs(args);
      if ("error" in parsed) return { error: parsed.error };
      if (Object.keys(parsed.filters).length > 0) {
        params.set("f", encodeDescobertaUrlFilters(parsed.filters));
      }
    }
    const qs = params.toString();
    path = qs ? `/app/contas?${qs}` : "/app/contas";
  } else if (view === "settings") {
    const section = typeof args.section === "string" ? args.section.trim().toLowerCase() : "";
    if (section === "integrations") {
      path = "?integrations";
    } else if (!section || (APP_SETTINGS_SECTIONS as readonly string[]).includes(section)) {
      path = `?settings=${section || "general"}`;
    } else {
      return {
        error: `section must be one of: integrations, ${APP_SETTINGS_SECTIONS.join(", ")}.`,
      };
    }
  } else {
    path = APP_VIEW_PATHS[view];
  }

  const label =
    typeof args.label === "string" && args.label.trim()
      ? args.label.trim().slice(0, 160)
      : APP_VIEW_DEFAULT_LABELS[view];
  const summary =
    typeof args.summary === "string" && args.summary.trim()
      ? args.summary.trim().slice(0, 400)
      : undefined;

  return {
    block: {
      kind: "app_link",
      view,
      label,
      path,
      ...(summary ? { summary } : {}),
    },
  };
}
