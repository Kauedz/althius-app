import type { AdapterContext, ArtifactStore, SandboxProvider } from "@althius/adapter-kit";
import { createAdapterContext } from "@althius/adapter-kit";
import type {
  AccountImportCounts,
  AccountStage,
  DiscoveryCriteria,
  ImportRow,
  MessageBlock,
} from "@althius/contracts";
import {
  ACCOUNT_NAME_MAX_LENGTH,
  AccountLocationSchema,
  AddCandidateInput,
  AddSignalInput,
  AssignableAccountStageSchema,
  CompanyRegistrySchema,
  CRM_STAGE,
  CreateAccountInput,
  CreateContactInput,
  CreateInteractionInput,
  CreateRoundInput,
  discoveryCredits,
  MarkInCrmInput,
  NO_SHOW_STAGE,
  normalizeCnpj,
  normalizeDomain,
  UpdateAccountInput,
} from "@althius/contracts";
import {
  ACCOUNTS_CSV_HEADER,
  accountCsvRow,
  accountsToCsv,
  type JsonBatchSource,
  neutralizeFormulaCell,
  parseAccountsCsv,
  parseAccountsJsonBatch,
  parseAccountTableRows,
} from "@althius/core";
import { SIGNAL_DISCOVERY_RECIPES, validJobRolePlan } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  addCandidate,
  cnpjInBase,
  createAccount,
  createContact,
  createInteraction,
  createRound,
  createSignal,
  enrichAccount,
  ensureNoShowFollowUpSequence,
  getAccountDetailRow,
  getPlatformCredits,
  importAccounts,
  isConfidentCompanyMatch,
  listAccountRows,
  listContactRows,
  listInteractionRows,
  listRoundRows,
  listSignalRows,
  markAccountInCrm,
  requestRoundRun,
  setAccountNextStep,
  toAccountDetailDto,
  toAccountDto,
  toContactDto,
  toInteractionDto,
  toRoundDto,
  toSignalDto,
  updateAccount,
} from "@althius/db";
import type { AccountImportJobRecord, AccountImportJobStore } from "./accounts-import-job.js";
import {
  computeAccountImportJobId,
  createAccountImportJobStore,
  createInitialAccountImportJob,
  formatImportJobProgress,
  serializeImportJobSummary,
  transitionAccountImportJob,
} from "./accounts-import-job.js";
import { isGenericContactName } from "./committee-tools.js";
import { resolveBotWorkspacePath } from "./computer-support.js";
import type { DiscoverySearchInput } from "./discovery-search-tool.js";
import { criteriaFromSearchInput } from "./discovery-search-tool.js";
import { parseScratchpadDueAt } from "./scratchpad-tools.js";
import { readXlsxTableRows } from "./spreadsheet-tool.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";

export type AccountToolDeps = {
  prisma: PrismaClient;
  /** Tells the open screens that the space's accounts changed. */
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  runDiscovery?: (() => Promise<unknown>) | undefined;
  reconcileDiscovery?: (() => Promise<unknown>) | undefined;
  artifacts?: ArtifactStore | undefined;
  maxUploadSizeBytes?: number | undefined;
  sandbox?: SandboxProvider | undefined;
  importJobStore?: AccountImportJobStore | undefined;
};

const PAGE_SIZE = 50;
const STAGE_ERROR = `stage must be one of ${AssignableAccountStageSchema.options.join(", ")}; ${CRM_STAGE} is set by the CRM send, not assigned.`;

type Creator = { createdByBotId?: string | undefined; createdByUserId: string };

function inputError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues
    .map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message))
    .join("; ");
}

/** Parses facts (domain, CNPJ, size, city, state) mentioned in a note. */
function extractFactsFromNote(note: string): {
  domain?: string;
  cnpj?: string;
  size?: string;
  city?: string;
  state?: string;
} {
  const result: { domain?: string; cnpj?: string; size?: string; city?: string; state?: string } =
    {};

  // Site / domain / URL
  const siteMatch =
    note.match(
      /(?:site|website|dom[íi]nio|url)[:\s]+(?:https?:\/\/)?([a-z0-9][a-z0-9.-]+\.[a-z]{2,})/i,
    ) ?? note.match(/https?:\/\/([a-z0-9][a-z0-9.-]+\.[a-z]{2,})/i);
  if (siteMatch?.[1]) {
    const domain = normalizeDomain(siteMatch[1]);
    if (domain) result.domain = domain;
  }

  // CNPJ: 14 digits or formatted 00.000.000/0000-00
  const cnpjMatch = note.match(/(?:cnpj[:\s]*)?(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/i);
  if (cnpjMatch?.[1]) {
    const cnpj = normalizeCnpj(cnpjMatch[1]);
    if (cnpj) result.cnpj = cnpj;
  }

  // Porte / size
  const sizeMatch = note.match(/(?:porte|tamanho)[:\s]+([^\n\r,;.]+)/i);
  if (sizeMatch?.[1]) {
    result.size = sizeMatch[1].trim();
  }

  // City / state
  const cityStateMatch = note.match(
    /(?:cidade|localiza[çc][ãa]o|munic[íi]pio)[:\s]+([^,\n\r]+)(?:,\s*([A-Za-z]{2}))?/i,
  );
  if (cityStateMatch?.[1]) {
    result.city = cityStateMatch[1].trim();
    if (cityStateMatch[2]) result.state = cityStateMatch[2].trim().toUpperCase();
  }
  const ufMatch = note.match(/(?:uf|estado)[:\s]+([A-Za-z]{2})\b/i);
  if (ufMatch?.[1] && !result.state) {
    result.state = ufMatch[1].trim().toUpperCase();
  }

  return result;
}

/** Newest-first pages keyed on `createdAt` and `id`, which never change, so a scan stays complete. */
function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`, "utf8").toString("base64url");
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } | { error: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const split = raw.indexOf("|");
  const createdAt = new Date(raw.slice(0, split));
  const id = raw.slice(split + 1);
  if (split <= 0 || Number.isNaN(createdAt.getTime()) || !id)
    return { error: "cursor is invalid." };
  return { createdAt, id };
}

function parseStage(value: string | undefined): { stage?: AccountStage } | { error: string } {
  if (value === undefined) return {};
  const parsed = AssignableAccountStageSchema.safeParse(value);
  return parsed.success ? { stage: parsed.data } : { error: STAGE_ERROR };
}

async function changed(deps: AccountToolDeps, spaceId: string) {
  await deps.onAccountChange?.(spaceId);
}

export async function accountList(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    q?: string | undefined;
    stage?: string | undefined;
    cursor?: string | undefined;
  },
) {
  let stage: AccountStage | undefined;
  if (input.stage !== undefined) {
    const parsed = parseStage(input.stage);
    // Listing may also ask for accounts already In CRM.
    if ("error" in parsed && input.stage !== CRM_STAGE) return parsed;
    stage = input.stage as AccountStage;
  }
  const cursor = input.cursor?.trim();
  let page: { createdAt: Date; id: string } | undefined;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    if ("error" in decoded) return decoded;
    page = decoded;
  }
  const rows = await listAccountRows(
    deps.prisma,
    input.spaceId,
    { q: input.q, stage },
    PAGE_SIZE + 1,
    page,
  );
  const shown = rows.slice(0, PAGE_SIZE);
  const next = rows.length > PAGE_SIZE ? shown.at(-1) : undefined;
  const now = new Date();
  return {
    accounts: shown.map((row) => toAccountDto(row, now)),
    ...(next ? { nextCursor: encodeCursor(next) } : {}),
  };
}

/** Reads one workspace account in full (profile, registry, contacts, recorded signals, recent interactions, sequences). */
export async function accountGet(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    viewerUserId?: string | undefined;
    accountId?: string | undefined;
    cnpj?: string | undefined;
    name?: string | undefined;
  },
) {
  let id = input.accountId?.trim();
  if (!id && input.cnpj) {
    const digits = normalizeCnpj(input.cnpj);
    if (!digits) return { error: "Enter a valid 14-digit CNPJ." };
    const found = await deps.prisma.targetAccount.findFirst({
      where: { spaceId: input.spaceId, legalIdentifier: digits },
      select: { id: true },
    });
    id = found?.id;
  }
  if (!id && input.name?.trim()) {
    const q = input.name.trim();
    const candidates = await deps.prisma.targetAccount.findMany({
      where: {
        spaceId: input.spaceId,
        archivedAt: null,
        name: { contains: q, mode: "insensitive" },
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, name: true },
    });
    const normalized = q.toLowerCase();
    const exact = candidates.find((row) => row.name.toLowerCase() === normalized);
    id = exact?.id ?? candidates[0]?.id;
  }
  if (!id) return { error: "Account not found. Pass accountId, cnpj, or a matching name." };

  const row = await getAccountDetailRow(deps.prisma, input.spaceId, id);
  if (!row) return { error: "Account not found." };
  const now = new Date();
  const [contacts, signals, interactions, sequences] = await Promise.all([
    listContactRows(deps.prisma, input.spaceId, row.id, 30),
    listSignalRows(deps.prisma, input.spaceId, row.id),
    listInteractionRows(deps.prisma, input.spaceId, row.id, input.viewerUserId ?? ""),
    deps.prisma.targetSequence.findMany({
      where: { spaceId: input.spaceId, accountId: row.id },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, name: true, status: true, createdAt: true, updatedAt: true },
    }),
  ]);
  return {
    account: toAccountDetailDto(row, now),
    contacts: contacts.map((contact) => toContactDto(contact)),
    signals: signals.slice(0, 25).map((signal) => toSignalDto(signal, now)),
    totalSignals: signals.length,
    interactions: interactions.slice(0, 15).map((interaction) => toInteractionDto(interaction)),
    sequences: sequences.map((seq) => ({
      id: seq.id,
      name: seq.name,
      status: seq.status,
      createdAt: seq.createdAt.toISOString(),
      updatedAt: seq.updatedAt.toISOString(),
    })),
  };
}

/** Lists recorded buying signals for one account or the whole workspace, newest first. */
export async function signalList(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    accountId?: string | undefined;
    typeId?: string | undefined;
    sinceDays?: number | undefined;
    limit?: number | undefined;
  },
) {
  const limit =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(100, Math.floor(input.limit)))
      : 30;
  const now = new Date();
  const since =
    typeof input.sinceDays === "number" && Number.isFinite(input.sinceDays) && input.sinceDays > 0
      ? new Date(now.getTime() - Math.min(365, Math.floor(input.sinceDays)) * 86_400_000)
      : undefined;
  const rows = await deps.prisma.targetAccountSignal.findMany({
    where: {
      spaceId: input.spaceId,
      ...(input.accountId?.trim() ? { accountId: input.accountId.trim() } : {}),
      ...(input.typeId?.trim() ? { typeId: input.typeId.trim() } : {}),
      ...(since ? { firedAt: { gte: since } } : {}),
    },
    include: { account: { select: { name: true } } },
    orderBy: [{ firedAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return {
    count: rows.length,
    signals: rows.map((row) => ({
      ...toSignalDto(row, now),
      accountName: row.account.name,
    })),
  };
}

/** What the account holds of the facts a bot can set, read back from the stored row: what "saved" means. */
export function savedAccountFacts(row: {
  domain: string | null;
  legalIdentifier: string | null;
  registryData: unknown;
  location: unknown;
}) {
  const registry = CompanyRegistrySchema.safeParse(row.registryData).data;
  const location = AccountLocationSchema.safeParse(row.location).data;
  return {
    domain: row.domain ?? null,
    cnpj: row.legalIdentifier ?? null,
    size: registry?.size ?? null,
    city: location?.city ?? null,
    state: location?.state ?? null,
  };
}

export async function accountCreate(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    name: string;
    domain?: string | undefined;
    cnpj?: string | undefined;
    segment?: string | undefined;
    fit?: string | undefined;
    stage?: string | undefined;
  } & Creator,
) {
  const stage = parseStage(input.stage);
  if ("error" in stage) return stage;
  const parsed = CreateAccountInput.safeParse({
    name: input.name,
    domain: input.domain,
    cnpj: input.cnpj,
    segment: input.segment,
    fit: input.fit,
    ...(stage.stage ? { stage: stage.stage } : {}),
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const result = await createAccount(deps.prisma, input.spaceId, parsed.data, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  if (!result.ok) return { error: result.error };
  await changed(deps, input.spaceId);
  return {
    account: toAccountDto(result.value, new Date()),
    saved: savedAccountFacts(result.value),
  };
}

/**
 * A bot proposes a company it found. The company waits in Discovery for a person to send it to Accounts, dismiss it or
 * exclude it. Only company data is taken: the schema has no place for a person's name, e-mail or phone. The answer
 * says when the company is excluded, already an account or already proposed, so the bot stops proposing it.
 */
export async function discoveryPropose(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    name: string;
    domain?: string | undefined;
    cnpj?: string | undefined;
    segment?: string | undefined;
    reason?: string | undefined;
    city?: string | undefined;
    state?: string | undefined;
    postalCode?: string | undefined;
  } & Creator,
) {
  const parsed = AddCandidateInput.safeParse({
    name: input.name,
    domain: input.domain,
    cnpj: input.cnpj,
    segment: input.segment,
    reason: input.reason,
    ...(input.city || input.state || input.postalCode
      ? { location: { city: input.city, state: input.state, postalCode: input.postalCode } }
      : {}),
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  // A company that cannot be told in the Federal Revenue's data is not proposed: a list written from memory or from a web
  // search holds names that may not exist. The companies discovery_search brings always carry their CNPJ.
  const cnpj = normalizeCnpj(input.cnpj ?? "");
  if (!cnpj) {
    return {
      error: "A company needs its CNPJ to be proposed.",
      stop: true,
      guidance:
        "Find companies with discovery_search, which brings each one with its CNPJ confirmed. Do not propose a company from memory or from a web search, and do not guess a CNPJ.",
    };
  }
  const known =
    typeof deps.prisma.$queryRaw === "function"
      ? await cnpjInBase(deps.prisma, cnpj).catch(() => undefined)
      : undefined;
  if (known === false) {
    return {
      error: "This CNPJ is not an active company in the Federal Revenue's data.",
      stop: true,
      guidance:
        "Do not propose it. Find companies with discovery_search instead, and never guess a CNPJ.",
    };
  }
  const result = await addCandidate(deps.prisma, input.spaceId, parsed.data, {
    source: "bot",
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  if ("error" in result) return { error: result.error };
  return {
    result: result.result,
    ...(result.result === "in_accounts"
      ? {
          message:
            "Esta empresa já é uma conta ativa no workspace associada a um membro da equipe. Não foi criada uma duplicata.",
        }
      : {}),
    ...(result.candidate ? { candidateId: result.candidate.id } : {}),
  };
}

/** The filters a drafted search may carry, as discovery_search takes them. */
export type RoundFilters = Omit<
  DiscoverySearchInput,
  "spaceId" | "exactCount" | "roles" | "signal" | "segment" | "state"
>;

/** A drafted search's filters as criteria: only the ones given, never the country or a place twice. */
function filterCriteria(filters: RoundFilters | undefined): Partial<DiscoveryCriteria> {
  if (!filters) return {};
  const { country: _country, ...criteria } = criteriaFromSearchInput({
    ...filters,
    spaceId: "",
    exactCount: 1,
  });
  return criteria;
}

/**
 * A bot drafts a company search for the person to review. The round is created off and manual: nothing is searched or
 * spent until the person turns it on or runs it, so a bot can never spend credits by itself.
 */
export async function discoveryRoundCreate(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    name: string;
    query?: string | undefined;
    industry?: string | undefined;
    technology?: string | undefined;
    state?: string | undefined;
    city?: string | undefined;
    country?: string | undefined;
    maxResults?: number | undefined;
    signal?: string | undefined;
    jobRoles?: string[] | undefined;
    /** The model's plan for the job search; kept only when it checks out against the roles' family. */
    rolePlan?: unknown;
    /** The filters the person chose, each in its own field, so the run applies them: words in the name apply nothing. */
    filters?: RoundFilters | undefined;
  } & Creator,
) {
  if (input.signal) {
    if (!(input.signal in SIGNAL_DISCOVERY_RECIPES)) {
      return {
        error: `This signal cannot be searched for. Use one of: ${Object.keys(SIGNAL_DISCOVERY_RECIPES).join(", ")}.`,
      };
    }
    const recipe = SIGNAL_DISCOVERY_RECIPES[input.signal];
    if (recipe?.source === "jobs" && (!input.jobRoles || input.jobRoles.length === 0)) {
      return { error: "A job-postings search needs at least one role in jobRoles." };
    }
  }
  const rolePlan = input.rolePlan
    ? validJobRolePlan(input.rolePlan, input.jobRoles ?? [])
    : undefined;
  const parsed = CreateRoundInput.safeParse({
    name: input.name,
    criteria: {
      query: input.query,
      industry: input.industry,
      technology: input.technology,
      state: input.state,
      city: input.city,
      ...(input.country ? { country: input.country } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      ...(input.jobRoles?.length ? { jobRoles: input.jobRoles } : {}),
      ...(rolePlan ? { rolePlan } : {}),
      ...filterCriteria(input.filters),
    },
    ...(input.maxResults !== undefined ? { maxResults: input.maxResults } : {}),
    enabled: false,
    frequency: "manual",
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const row = await createRound(deps.prisma, input.spaceId, parsed.data as never, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  return {
    round: toRoundDto(row),
    note: "Drafted and off: the person reviews it and runs it in Discovery.",
  };
}

/**
 * The workspace's company searches, each with what one run costs and how many companies it keeps, and the credits the
 * workspace has: what a bot needs to tell the person before it asks to run one.
 */
export async function discoveryRoundList(deps: AccountToolDeps, input: { spaceId: string }) {
  const rows = await listRoundRows(deps.prisma, input.spaceId);
  const space = await deps.prisma.space.findUnique({
    where: { id: input.spaceId },
    select: { organizationId: true },
  });
  const credits = space
    ? (await getPlatformCredits(deps.prisma, space.organizationId, new Date())).balance.total
    : 0;
  return {
    creditsAvailable: credits,
    rounds: rows.map((row) => {
      const round = toRoundDto(row);
      return {
        id: round.id,
        name: round.name,
        criteria: round.criteria,
        maxCompanies: round.maxResults,
        creditsPerRun: discoveryCredits({
          requested: round.maxResults,
          criteria: round.criteria,
        }).estimate,
        frequency: round.frequency,
        enabled: round.enabled,
        lastRun: round.lastRunStatus,
        waitingToRun: round.runRequested,
      };
    }),
  };
}

/** Where the companies a search found are shown, in the app. */
/** The Discovery tab, where a search's companies are listed. */
export const DISCOVERY_VIEW = "/app/contas?tab=discovery";

/**
 * Asks for one run of a search. The person approves it on a card that shows what the bot passed, so the numbers are
 * checked here against the real ones: a bot cannot ask for a run that costs more than its card said. The run itself
 * is done by the worker, which charges the credits and keeps the companies.
 */
export async function discoveryRoundRun(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    roundId?: string;
    name?: string;
    credits?: number;
    maxCompanies?: number;
    alreadyConfirmed?: boolean;
  },
) {
  const rows = await listRoundRows(deps.prisma, input.spaceId);
  const normalize = (str: string) =>
    str.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

  let row: (typeof rows)[number] | undefined;
  if (input.roundId) {
    row = rows.find((item) => item.id === input.roundId);
  } else if (input.name) {
    const query = normalize(input.name);
    const exactMatches = rows.filter((item) => normalize(item.name) === query);
    if (exactMatches.length === 1) {
      row = exactMatches[0];
    } else if (exactMatches.length > 1) {
      const candidates = exactMatches.map((r) => r.name);
      return {
        error: `More than one saved search matches “${input.name}”: ${candidates.join(", ")}. Ask the person which one they want to run.`,
        candidates,
      };
    } else {
      const partialMatches = rows.filter((item) => normalize(item.name).includes(query));
      if (partialMatches.length === 1) {
        row = partialMatches[0];
      } else if (partialMatches.length > 1) {
        const candidates = partialMatches.map((r) => r.name);
        return {
          error: `More than one saved search matches “${input.name}”: ${candidates.join(", ")}. Ask the person which one they want to run.`,
          candidates,
        };
      }
    }
  }

  if (!row) return { error: "Search not found. List the searches first." };

  const credits =
    typeof input.credits === "number" && !Number.isNaN(input.credits) ? input.credits : undefined;
  const maxCompanies =
    typeof input.maxCompanies === "number" && !Number.isNaN(input.maxCompanies)
      ? input.maxCompanies
      : undefined;

  const actualCredits = discoveryCredits({
    requested: row.maxResults,
    criteria: toRoundDto(row).criteria,
  }).estimate;
  if (
    !input.alreadyConfirmed &&
    credits !== undefined &&
    maxCompanies !== undefined &&
    (credits !== actualCredits || maxCompanies !== row.maxResults)
  ) {
    return {
      error: `The numbers on the card do not match: a run costs ${actualCredits} credits and keeps ${row.maxResults} companies. List the searches again and ask with those numbers.`,
    };
  }
  if (row.runRequestedAt) return { error: "This search is already waiting to run." };
  const since = new Date(Date.now() - 5_000).toISOString();
  await requestRoundRun(deps.prisma, input.spaceId, row.id);
  if (
    typeof (deps.prisma as unknown as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === "function"
  ) {
    await (
      deps.prisma as unknown as {
        $queryRawUnsafe(query: string, ...args: unknown[]): Promise<unknown>;
      }
    )
      .$queryRawUnsafe(
        "SELECT pg_notify($1, $2)",
        "althius_events",
        JSON.stringify({ topic: "discovery:run", payload: "" }),
      )
      .catch(() => undefined);
  }
  await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
  return {
    ok: true,
    roundId: row.id,
    name: row.name,
    status: "running",
    since,
    view: DISCOVERY_VIEW,
    note: `The search “${row.name}” is running. I will tell you when its companies arrive.`,
  };
}

export async function accountUpdate(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    id: string;
    name?: string | undefined;
    domain?: string | undefined;
    cnpj?: string | undefined;
    segment?: string | undefined;
    fit?: string | undefined;
    stage?: string | undefined;
    size?: string | undefined;
    city?: string | undefined;
    state?: string | undefined;
  },
) {
  const stage = parseStage(input.stage);
  if ("error" in stage) return stage;
  const parsed = UpdateAccountInput.safeParse({
    id: input.id,
    name: input.name,
    domain: input.domain,
    cnpj: input.cnpj,
    segment: input.segment,
    fit: input.fit,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  if (input.cnpj) {
    const existing = await deps.prisma.targetAccount.findFirst({
      where: { id: input.id, spaceId: input.spaceId },
    });
    if (existing) {
      const isMatch = isConfidentCompanyMatch(
        {
          name: existing.name,
          domain: existing.domain,
          legalIdentifier: existing.legalIdentifier,
          location: existing.location as never,
          registryData: existing.registryData as never,
        },
        {
          cnpj: input.cnpj,
          domain: input.domain,
          city: input.city,
          state: input.state,
        },
      );
      if (!isMatch) {
        return {
          error:
            "Company data does not match the account's verified domain or location without ambiguity. Nothing was saved: tell the person the CNPJ is still to be confirmed and leave it empty.",
        };
      }
    }
  }

  const previousStage =
    stage.stage === NO_SHOW_STAGE
      ? (
          await deps.prisma.targetAccount.findFirst({
            where: { id: input.id, spaceId: input.spaceId },
            select: { stage: true },
          })
        )?.stage
      : undefined;
  const result = await updateAccount(deps.prisma, input.spaceId, {
    ...parsed.data,
    ...stage,
    size: input.size,
    city: input.city,
    state: input.state,
  });
  if (!result.ok) return { error: result.error };
  if (stage.stage === NO_SHOW_STAGE && previousStage !== NO_SHOW_STAGE) {
    await ensureNoShowFollowUpSequence(deps.prisma as never, input.spaceId, {
      accountId: input.id,
    }).catch(() => undefined);
  }
  await changed(deps, input.spaceId);
  return {
    account: toAccountDto(result.value, new Date()),
    saved: savedAccountFacts(result.value),
  };
}

export async function contactList(
  deps: AccountToolDeps,
  input: { spaceId: string; accountId: string; cursor?: string | undefined },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { id: true },
  });
  if (!account) return { error: "Account not found." };
  const cursor = input.cursor?.trim();
  let page: { createdAt: Date; id: string } | undefined;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    if ("error" in decoded) return decoded;
    page = decoded;
  }
  const rows = await listContactRows(
    deps.prisma,
    input.spaceId,
    input.accountId,
    PAGE_SIZE + 1,
    page,
  );
  const shown = rows.slice(0, PAGE_SIZE);
  const next = rows.length > PAGE_SIZE ? shown.at(-1) : undefined;
  return {
    contacts: shown.map(toContactDto),
    ...(next ? { nextCursor: encodeCursor(next) } : {}),
  };
}

export async function contactAdd(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    name: string;
    role?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
    linkedinUrl?: string | undefined;
    committeeRole?: string | undefined;
  } & Creator,
) {
  if (isGenericContactName(input.name)) {
    return { error: "Enter a person's name, not a generic department or email." };
  }
  const parsed = CreateContactInput.safeParse({
    accountId: input.accountId,
    name: input.name,
    role: input.role,
    email: input.email,
    phone: input.phone,
    linkedinUrl: input.linkedinUrl,
    committeeRole: input.committeeRole,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const result = await createContact(deps.prisma, input.spaceId, parsed.data, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  if (!result.ok) return { error: result.error };
  await changed(deps, input.spaceId);
  return { contact: toContactDto(result.value) };
}

export async function signalAdd(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    phrase: string;
    source?: string | undefined;
    firedAt?: string | undefined;
    typeId?: string | undefined;
    evidenceUrl?: string | undefined;
    snippet?: string | undefined;
    publishedAt?: string | undefined;
    confidence?: number | undefined;
    dedupeKey?: string | undefined;
  } & Creator,
) {
  const parsed = AddSignalInput.safeParse({
    accountId: input.accountId,
    phrase: input.phrase,
    source: input.source,
    firedAt: input.firedAt,
    typeId: input.typeId,
    evidenceUrl: input.evidenceUrl,
    snippet: input.snippet,
    publishedAt: input.publishedAt,
    confidence: input.confidence,
    dedupeKey: input.dedupeKey,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const result = await createSignal(
    deps.prisma,
    input.spaceId,
    parsed.data,
    { createdByBotId: input.createdByBotId ?? null, createdByUserId: input.createdByUserId },
    { detector: input.createdByBotId ? "bot" : "user" },
  );
  if (!result.ok) return { error: result.error };
  if (result.duplicate) return { duplicate: true, signal: { id: result.value.id } };
  await changed(deps, input.spaceId);
  const { id, phrase, source, firedAt } = result.value;
  return {
    signal: { id, accountId: input.accountId, phrase, source, firedAt: firedAt.toISOString() },
  };
}

export async function interactionList(
  deps: AccountToolDeps,
  /** `userId` is the person the bot works for: it reads only what they may read. */
  input: { spaceId: string; userId: string; accountId: string },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { id: true },
  });
  if (!account) return { error: "Account not found." };
  const rows = await listInteractionRows(deps.prisma, input.spaceId, input.accountId, input.userId);
  return { interactions: rows.map(toInteractionDto) };
}

export async function interactionAdd(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    kind: string;
    channel?: string | undefined;
    contactId?: string | undefined;
    note?: string | undefined;
    occurredAt?: string | undefined;
    address?: string | undefined;
  } & Creator,
) {
  const parsed = CreateInteractionInput.safeParse({
    accountId: input.accountId,
    kind: input.kind,
    channel: input.channel,
    contactId: input.contactId,
    note: input.note,
    address: input.address,
    occurredAt: input.occurredAt,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  if (input.note) {
    const facts = extractFactsFromNote(input.note);
    if (Object.keys(facts).length > 0) {
      await enrichAccount(deps.prisma, input.spaceId, input.accountId, facts);
    }
  }
  const result = await createInteraction(deps.prisma, input.spaceId, parsed.data, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
    origin: "bot",
  });
  if (!result.ok) return { error: result.error };
  await changed(deps, input.spaceId);
  return { interaction: toInteractionDto(result.value) };
}

/** The bot finished sending the account to a CRM: In CRM, with where it went. */
export async function accountMarkInCrm(
  deps: AccountToolDeps,
  input: { spaceId: string; accountId: string; crm: string; url?: string | undefined },
) {
  const parsed = MarkInCrmInput.safeParse({
    id: input.accountId,
    crmName: input.crm,
    crmUrl: input.url,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };
  const row = await markAccountInCrm(deps.prisma, input.spaceId, parsed.data);
  if (!row) return { error: "Account not found." };
  await changed(deps, input.spaceId);
  return { account: toAccountDetailDto(row, new Date()) };
}

/** Sets or clears the next scheduled follow-up date and note on an account. */
export async function accountNextStep(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    nextStepAt?: string | null | undefined;
    nextStepNote?: string | null | undefined;
  },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  let parsedDate: Date | null | undefined;
  if (input.nextStepAt !== undefined) {
    const parsed = parseScratchpadDueAt(input.nextStepAt);
    if ("error" in parsed) {
      return { error: parsed.error.replace("dueAt", "nextStepAt") };
    }
    parsedDate = parsed.value;
  }
  let note: string | null | undefined;
  if (input.nextStepNote !== undefined) {
    if (input.nextStepNote === null || input.nextStepNote.trim() === "") {
      note = null;
    } else if (input.nextStepNote.trim().length > 500) {
      return { error: "nextStepNote must be at most 500 characters." };
    } else {
      note = input.nextStepNote.trim();
    }
  }
  const result = await setAccountNextStep(deps.prisma, input.spaceId, {
    id: input.accountId.trim(),
    ...(parsedDate !== undefined ? { nextStepAt: parsedDate } : {}),
    ...(note !== undefined ? { nextStepNote: note } : {}),
  });
  if (!result.ok) return { error: result.error };
  await changed(deps, input.spaceId);
  return { account: toAccountDto(result.value, new Date()) };
}

const EXPORT_MAX_ACCOUNTS = 1000;
const IMPORT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function buildAccountsXlsxBytes(
  accounts: ReturnType<typeof toAccountDto>[],
  contacts: ReturnType<typeof toContactDto>[],
): Promise<Uint8Array> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Accounts", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.addRow([...ACCOUNTS_CSV_HEADER]);
  const byAccount = new Map<string, ReturnType<typeof toContactDto>[]>();
  for (const contact of contacts) {
    byAccount.set(contact.accountId, [...(byAccount.get(contact.accountId) ?? []), contact]);
  }
  for (const account of accounts) {
    const people = byAccount.get(account.id) ?? [];
    if (people.length === 0) {
      sheet.addRow(accountCsvRow(account, undefined).map(neutralizeFormulaCell));
    } else {
      for (const person of people) {
        sheet.addRow(accountCsvRow(account, person).map(neutralizeFormulaCell));
      }
    }
  }
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, sheet.rowCount), column: ACCOUNTS_CSV_HEADER.length },
  };
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/** Export filtered accounts + contacts as CSV or XLSX artifact attached to the thread. */
export async function accountsExport(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    userId: string;
    botId: string;
    groupId?: string | undefined;
    runId: string;
    executionId: string;
    format?: string | undefined;
    q?: string | undefined;
    stage?: string | undefined;
    limit?: number | undefined;
    publish: (block: Extract<MessageBlock, { kind: "image" | "file" }>) => Promise<void>;
  },
) {
  if (!deps.artifacts) return { error: "Artifact storage is unavailable." };
  const format =
    input.format === "xlsx" ? "xlsx" : input.format === "csv" || !input.format ? "csv" : null;
  if (!format) return { error: "format must be csv or xlsx." };
  let stage: AccountStage | undefined;
  if (input.stage !== undefined) {
    const parsed = parseStage(input.stage);
    if ("error" in parsed && input.stage !== CRM_STAGE) return parsed;
    stage = input.stage as AccountStage;
  }
  const take = Math.min(
    EXPORT_MAX_ACCOUNTS,
    Math.max(1, Math.trunc(input.limit ?? EXPORT_MAX_ACCOUNTS)),
  );
  const rows = await listAccountRows(deps.prisma, input.spaceId, { q: input.q, stage }, take);
  const now = new Date();
  const accounts = rows.map((row) => toAccountDto(row, now));
  const exportedIds = new Set(accounts.map((account) => account.id));
  const contactRows =
    accounts.length > 0
      ? await listContactRows(deps.prisma, input.spaceId, undefined, EXPORT_MAX_ACCOUNTS * 5)
      : [];
  const contacts = contactRows
    .filter((contact) => exportedIds.has(contact.accountId))
    .map(toContactDto);
  const bytes =
    format === "xlsx"
      ? await buildAccountsXlsxBytes(accounts, contacts)
      : new TextEncoder().encode(accountsToCsv(accounts, contacts));
  const fileName = `accounts-export.${format}`;
  const attached = await attachWorkspaceFileToThread(
    {
      prisma: deps.prisma,
      artifacts: deps.artifacts,
      maxUploadSizeBytes: deps.maxUploadSizeBytes,
    },
    {
      spaceId: input.spaceId,
      userId: input.userId,
      botId: input.botId,
      groupId: input.groupId,
      runId: input.runId,
      filePath: fileName,
      bytes,
      operationId: input.executionId,
      name: fileName,
    },
  );
  await input.publish(attached.block);
  return {
    ok: true,
    artifactId: attached.artifactId,
    fileName,
    format,
    accountCount: accounts.length,
    contactCount: contacts.length,
  };
}

type ResolvedImportBatch = {
  rows: ImportRow[];
  cnpjs: string[];
  counts: AccountImportCounts;
  extractionRejected: Array<{ row: number; reason: string; source?: string; cnpj?: string }>;
  problems: string[];
  sourceFormat: "json" | "csv" | "xlsx" | "mixed";
  sourcesProcessed: number;
};

const ATTACHMENT_PATH_ID = /(?:^|[\\/])attachments[\\/]([^\\/.]+)\.[a-z0-9]+$/i;

function isJsonSourceMeta(name: string, mimeType?: string | null, previewText?: string): boolean {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType ?? "").toLowerCase();
  if (
    lowerMime.includes("json") ||
    lowerName.endsWith(".json") ||
    lowerName.endsWith(".jsonl") ||
    lowerName.endsWith(".ndjson")
  ) {
    return true;
  }
  if (previewText) {
    const trimmed = previewText.replace(/^\ufeff/, "").trimStart();
    return trimmed.startsWith("{") || trimmed.startsWith("[");
  }
  return false;
}

function isXlsxSourceMeta(name: string, mimeType?: string | null): boolean {
  const lowerName = name.toLowerCase();
  return (
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    lowerName.endsWith(".xlsx")
  );
}

function collectNormalizedSources(input: {
  csvText?: string | undefined;
  jsonText?: string | undefined;
  jsonTexts?: readonly string[] | undefined;
  artifactId?: string | undefined;
  artifactIds?: readonly string[] | undefined;
  filePath?: string | undefined;
  filePaths?: readonly string[] | undefined;
}) {
  const artifactIds = [
    ...(input.artifactId?.trim() ? [input.artifactId.trim()] : []),
    ...(input.artifactIds ?? []).map((id) => id.trim()).filter(Boolean),
  ];
  const filePaths = [
    ...(input.filePath?.trim() ? [input.filePath.trim()] : []),
    ...(input.filePaths ?? []).map((p) => p.trim()).filter(Boolean),
  ];
  const jsonTexts = [
    ...(input.jsonText?.trim() ? [input.jsonText] : []),
    ...(input.jsonTexts ?? []).filter((text) => text.trim().length > 0),
  ];
  const csvText = input.csvText?.trim() ? input.csvText : undefined;
  return {
    artifactIds: [...new Set(artifactIds)],
    filePaths: [...new Set(filePaths)],
    jsonTexts,
    csvText,
  };
}

function countsForTabularRows(rows: readonly ImportRow[]): {
  rows: ImportRow[];
  cnpjs: string[];
  counts: AccountImportCounts;
  extractionRejected: Array<{ row: number; reason: string; cnpj?: string }>;
} {
  const seenCnpjs = new Set<string>();
  const cnpjs: string[] = [];
  const dedupedRows: ImportRow[] = [];
  const extractionRejected: Array<{ row: number; reason: string; cnpj?: string }> = [];
  let valid = 0;
  let invalid = 0;
  let duplicates = 0;

  for (const [index, row] of rows.entries()) {
    const rawCnpj = row.cnpj?.trim();
    if (rawCnpj) {
      const normalized = normalizeCnpj(rawCnpj);
      if (!normalized) {
        invalid += 1;
        extractionRejected.push({ row: index + 1, reason: "Invalid CNPJ", cnpj: rawCnpj });
        continue;
      }
      if (seenCnpjs.has(normalized)) {
        duplicates += 1;
        continue;
      }
      seenCnpjs.add(normalized);
      cnpjs.push(normalized);
      dedupedRows.push({ ...row, cnpj: normalized });
      valid += 1;
      continue;
    }
    dedupedRows.push(row);
    valid += 1;
  }

  return {
    rows: dedupedRows,
    cnpjs,
    counts: { total: rows.length, valid, invalid, duplicates },
    extractionRejected,
  };
}

async function loadRawArtifact(
  deps: AccountToolDeps,
  spaceId: string,
  artifactId: string,
  adapterContext: AdapterContext,
): Promise<{ name: string; mimeType: string; bytes: Uint8Array } | { error: string }> {
  if (!deps.artifacts) return { error: "Artifact storage is unavailable." };
  const row = await deps.prisma.artifact.findFirst({
    where: { id: artifactId, spaceId },
    select: { storageKey: true, mimeType: true, name: true },
  });
  if (!row) return { error: `Artifact not found: ${artifactId}` };
  const bytes = await deps.artifacts.get(row.storageKey, adapterContext);
  return { name: row.name, mimeType: row.mimeType, bytes };
}

async function resolveImportSource(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    botId?: string | undefined;
    csvText?: string | undefined;
    jsonText?: string | undefined;
    jsonTexts?: readonly string[] | undefined;
    artifactId?: string | undefined;
    artifactIds?: readonly string[] | undefined;
    filePath?: string | undefined;
    filePaths?: readonly string[] | undefined;
    computerMode?: Parameters<typeof resolveBotWorkspacePath>[0] | undefined;
    getComputer?: (() => Promise<unknown>) | undefined;
    adapterContext?: AdapterContext | undefined;
  },
): Promise<ResolvedImportBatch | { error: string }> {
  const normalized = collectNormalizedSources(input);
  const adapterContext =
    input.adapterContext ??
    createAdapterContext(
      { userId: input.spaceId, spaceId: input.spaceId },
      input.botId ?? "bot",
      "accounts-import",
    );

  const jsonSources: JsonBatchSource[] = [];
  const tabularRows: ImportRow[] = [];
  const problems = new Set<string>();
  const formats = new Set<"json" | "csv" | "xlsx">();
  let sourcesProcessed = 0;

  if (normalized.csvText) {
    formats.add("csv");
    sourcesProcessed += 1;
    const parsed = parseAccountsCsv(normalized.csvText);
    for (const problem of parsed.problems) problems.add(problem);
    tabularRows.push(...parsed.rows);
  }

  for (const [index, text] of normalized.jsonTexts.entries()) {
    formats.add("json");
    jsonSources.push({ name: `inline-${index + 1}.json`, text });
  }

  const loadedArtifactIds = new Set<string>();
  for (const artifactId of normalized.artifactIds) {
    if (loadedArtifactIds.has(artifactId)) continue;
    loadedArtifactIds.add(artifactId);
    const loaded = await loadRawArtifact(deps, input.spaceId, artifactId, adapterContext);
    if ("error" in loaded) return loaded;
    if (isXlsxSourceMeta(loaded.name, loaded.mimeType)) {
      formats.add("xlsx");
      sourcesProcessed += 1;
      const xlsx = await readXlsxTableRows(loaded.bytes);
      const parsed = parseAccountTableRows(xlsx.tableRows);
      for (const problem of parsed.problems) problems.add(problem);
      tabularRows.push(...parsed.rows);
    } else {
      const text = new TextDecoder("utf-8").decode(loaded.bytes);
      if (isJsonSourceMeta(loaded.name, loaded.mimeType, text)) {
        formats.add("json");
        jsonSources.push({ name: loaded.name, text });
      } else {
        formats.add("csv");
        sourcesProcessed += 1;
        const parsed = parseAccountsCsv(text);
        for (const problem of parsed.problems) problems.add(problem);
        tabularRows.push(...parsed.rows);
      }
    }
  }

  for (const filePath of normalized.filePaths) {
    // Fast-path: attachments/<artifactId>.<ext> paths can be read directly from ArtifactStore
    // without waking or cold-starting a sandbox computer.
    const attachmentMatch = filePath.match(ATTACHMENT_PATH_ID);
    if (
      attachmentMatch?.[1] &&
      deps.artifacts &&
      typeof deps.prisma.artifact?.findFirst === "function"
    ) {
      const artifactId = attachmentMatch[1];
      if (!loadedArtifactIds.has(artifactId)) {
        const direct = await loadRawArtifact(deps, input.spaceId, artifactId, adapterContext);
        if (!("error" in direct)) {
          loadedArtifactIds.add(artifactId);
          if (isXlsxSourceMeta(direct.name, direct.mimeType)) {
            formats.add("xlsx");
            sourcesProcessed += 1;
            const xlsx = await readXlsxTableRows(direct.bytes);
            const parsed = parseAccountTableRows(xlsx.tableRows);
            for (const problem of parsed.problems) problems.add(problem);
            tabularRows.push(...parsed.rows);
          } else {
            const text = new TextDecoder("utf-8").decode(direct.bytes);
            if (isJsonSourceMeta(direct.name, direct.mimeType, text)) {
              formats.add("json");
              jsonSources.push({ name: direct.name, text });
            } else {
              formats.add("csv");
              sourcesProcessed += 1;
              const parsed = parseAccountsCsv(text);
              for (const problem of parsed.problems) problems.add(problem);
              tabularRows.push(...parsed.rows);
            }
          }
          continue;
        }
      } else {
        continue;
      }
    }

    if (!deps.sandbox || !input.getComputer || !input.botId) {
      return { error: "Workspace files are unavailable without a computer." };
    }
    const resolved = resolveBotWorkspacePath(
      input.computerMode ?? "dedicated",
      input.botId,
      filePath,
    );
    const bytes = await deps.sandbox.readFile(
      (await input.getComputer()) as never,
      resolved,
      adapterContext,
    );
    if (isXlsxSourceMeta(filePath)) {
      formats.add("xlsx");
      sourcesProcessed += 1;
      const xlsx = await readXlsxTableRows(bytes);
      const parsed = parseAccountTableRows(xlsx.tableRows);
      for (const problem of parsed.problems) problems.add(problem);
      tabularRows.push(...parsed.rows);
    } else {
      const text = new TextDecoder("utf-8").decode(bytes);
      if (isJsonSourceMeta(filePath, undefined, text)) {
        formats.add("json");
        jsonSources.push({ name: filePath, text });
      } else {
        formats.add("csv");
        sourcesProcessed += 1;
        const parsed = parseAccountsCsv(text);
        for (const problem of parsed.problems) problems.add(problem);
        tabularRows.push(...parsed.rows);
      }
    }
  }

  if (formats.size === 0) {
    return {
      error: "Provide csvText, jsonText/jsonTexts, artifactId/artifactIds, or filePath/filePaths.",
    };
  }

  const sourceFormat: ResolvedImportBatch["sourceFormat"] =
    formats.size > 1 ? "mixed" : ([...formats][0] ?? "csv");

  if (jsonSources.length > 0 && tabularRows.length === 0) {
    const batch = parseAccountsJsonBatch(jsonSources);
    for (const problem of batch.problems) problems.add(problem);
    return {
      rows: batch.rows,
      cnpjs: batch.cnpjs,
      counts: batch.counts,
      extractionRejected: batch.rejected,
      problems: [...problems],
      sourceFormat,
      sourcesProcessed: sourcesProcessed + batch.sourcesProcessed,
    };
  }

  const tabular = countsForTabularRows(tabularRows);
  if (jsonSources.length === 0) {
    return {
      rows: tabular.rows,
      cnpjs: tabular.cnpjs,
      counts: tabular.counts,
      extractionRejected: tabular.extractionRejected,
      problems: [...problems],
      sourceFormat,
      sourcesProcessed,
    };
  }

  // Mixed batch: combine JSON batch + tabular rows and deduplicate shared CNPJs cleanly.
  const jsonBatch = parseAccountsJsonBatch(jsonSources);
  for (const problem of jsonBatch.problems) problems.add(problem);
  const seenCnpjs = new Set(jsonBatch.cnpjs);
  const mergedRows = [...jsonBatch.rows];
  const mergedCnpjs = [...jsonBatch.cnpjs];
  let duplicates = jsonBatch.counts.duplicates + tabular.counts.duplicates;
  let valid = jsonBatch.counts.valid;
  const invalid = jsonBatch.counts.invalid + tabular.counts.invalid;
  for (const row of tabular.rows) {
    if (row.cnpj && seenCnpjs.has(row.cnpj)) {
      duplicates += 1;
      continue;
    }
    if (row.cnpj) {
      seenCnpjs.add(row.cnpj);
      mergedCnpjs.push(row.cnpj);
    }
    mergedRows.push(row);
    valid += 1;
  }
  return {
    rows: mergedRows,
    cnpjs: mergedCnpjs,
    counts: {
      total: jsonBatch.counts.total + tabular.counts.total,
      valid,
      invalid,
      duplicates,
    },
    extractionRejected: [...jsonBatch.rejected, ...tabular.extractionRejected],
    problems: [...problems],
    sourceFormat,
    sourcesProcessed: sourcesProcessed + jsonBatch.sourcesProcessed,
  };
}

/** Query the real persisted state and progress of an account import job. */
export async function getAccountImportJobStatus(
  deps: AccountToolDeps,
  input: { spaceId: string; jobId: string },
) {
  const store = deps.importJobStore ?? createAccountImportJobStore(deps.prisma);
  const job = await store.get(input.spaceId, input.jobId.trim());
  if (!job) {
    return { error: `Import job not found: ${input.jobId}` };
  }
  return serializeImportJobSummary(job);
}

/**
 * Preview (dryRun=true by default) or commit a bulk JSON/CSV/XLSX account import into the space
 * with a persistent, idempotent job state machine (queued/extracting/ready/importing/completed/failed).
 */
export async function accountsImport(
  deps: AccountToolDeps,
  input: {
    spaceId: string;
    jobId?: string | undefined;
    statusOnly?: boolean | undefined;
    runId?: string | undefined;
    csvText?: string | undefined;
    jsonText?: string | undefined;
    jsonTexts?: readonly string[] | undefined;
    artifactId?: string | undefined;
    artifactIds?: readonly string[] | undefined;
    filePath?: string | undefined;
    filePaths?: readonly string[] | undefined;
    botId?: string | undefined;
    dryRun?: boolean | undefined;
    computerMode?: Parameters<typeof resolveBotWorkspacePath>[0] | undefined;
    getComputer?: (() => Promise<unknown>) | undefined;
    adapterContext?: AdapterContext | undefined;
    onProgress?:
      | ((message: string, job: AccountImportJobRecord) => Promise<void> | void)
      | undefined;
  } & Creator,
) {
  const store = deps.importJobStore ?? createAccountImportJobStore(deps.prisma);
  const normalized = collectNormalizedSources(input);
  const hasExplicitSources =
    Boolean(normalized.csvText) ||
    normalized.jsonTexts.length > 0 ||
    normalized.artifactIds.length > 0 ||
    normalized.filePaths.length > 0;

  const jobId =
    input.jobId?.trim() ||
    (hasExplicitSources
      ? computeAccountImportJobId({
          spaceId: input.spaceId,
          artifactIds: normalized.artifactIds,
          filePaths: normalized.filePaths,
          csvText: normalized.csvText,
          jsonTexts: normalized.jsonTexts,
        })
      : "");

  if (input.statusOnly) {
    if (!jobId) return { error: "Provide jobId or import sources to inspect job status." };
    return getAccountImportJobStatus(deps, { spaceId: input.spaceId, jobId });
  }

  const dryRun = input.dryRun ?? true;
  const existingJob = jobId ? await store.get(input.spaceId, jobId) : null;

  const emitProgress = async (job: AccountImportJobRecord) => {
    await input.onProgress?.(formatImportJobProgress(job), job);
  };

  // Idempotency: a completed job returns its persisted result without reprocessing or duplicating.
  if (existingJob?.state === "completed" && existingJob.finalResult) {
    const progressMessage = formatImportJobProgress(existingJob);
    await emitProgress(existingJob);
    if (dryRun) {
      return {
        dryRun: true,
        jobId: existingJob.jobId,
        state: existingJob.state,
        status: existingJob.state,
        transitions: [...existingJob.transitions],
        alreadyCompleted: true,
        sourceFormat: existingJob.sourceFormat,
        sourcesProcessed: existingJob.sourcesProcessed,
        totalRows: existingJob.rows.length,
        counts: { ...existingJob.counts },
        preview: existingJob.preview ?? {
          created: 0,
          ignored: existingJob.rows.length,
          rejected: existingJob.counts.invalid,
        },
        wouldCreate: 0,
        wouldSkipExisting: existingJob.rows.length,
        rejected: existingJob.previewRejected ?? [],
        cnpjs: [...existingJob.cnpjs],
        result: existingJob.finalResult,
        progressMessage,
      };
    }
    return {
      dryRun: false,
      jobId: existingJob.jobId,
      state: existingJob.state,
      status: existingJob.state,
      transitions: [...existingJob.transitions],
      idempotentReplay: true,
      resumed: false,
      counts: { ...existingJob.counts },
      extractionRejected: [...existingJob.extractionRejected],
      progressMessage,
      ...existingJob.finalResult,
    };
  }

  if (dryRun) {
    if (!hasExplicitSources && !existingJob) {
      return {
        error:
          "Provide csvText, jsonText/jsonTexts, artifactId/artifactIds, or filePath/filePaths.",
      };
    }

    const sourceKeys = [
      ...normalized.artifactIds.map((id) => `artifact:${id}`),
      ...normalized.filePaths.map((p) => `file:${p}`),
      ...(normalized.csvText ? ["inline:csv"] : []),
      ...normalized.jsonTexts.map((_, i) => `inline:json:${i + 1}`),
    ];

    const job =
      existingJob && !hasExplicitSources
        ? existingJob
        : createInitialAccountImportJob({
            jobId,
            spaceId: input.spaceId,
            sourceFormat: normalized.jsonTexts.length > 0 ? "json" : "csv",
            sourceKeys,
          });

    if (hasExplicitSources) {
      await store.save(job, input.runId);
      await emitProgress(job);

      transitionAccountImportJob(job, "extracting");
      await store.save(job, input.runId);
      await emitProgress(job);

      const loaded = await resolveImportSource(deps, input);
      if ("error" in loaded) {
        job.lastError = loaded.error;
        transitionAccountImportJob(job, "failed");
        await store.save(job, input.runId);
        await emitProgress(job);
        return {
          dryRun: true,
          jobId: job.jobId,
          state: job.state,
          status: job.state,
          transitions: [...job.transitions],
          error: loaded.error,
          progressMessage: formatImportJobProgress(job),
        };
      }
      if (loaded.problems.length > 0) {
        const message = `Import file problem: ${loaded.problems.join(", ")}`;
        job.sourceFormat = loaded.sourceFormat;
        job.sourcesProcessed = loaded.sourcesProcessed;
        job.counts = loaded.counts;
        job.extractionRejected = loaded.extractionRejected;
        job.lastError = message;
        transitionAccountImportJob(job, "failed");
        await store.save(job, input.runId);
        await emitProgress(job);
        return {
          dryRun: true,
          jobId: job.jobId,
          state: job.state,
          status: job.state,
          transitions: [...job.transitions],
          error: message,
          problems: loaded.problems,
          counts: loaded.counts,
          totalRows: 0,
          progressMessage: formatImportJobProgress(job),
        };
      }

      job.sourceFormat = loaded.sourceFormat;
      job.sourcesProcessed = loaded.sourcesProcessed;
      job.rows = loaded.rows;
      job.cnpjs = loaded.cnpjs;
      job.counts = loaded.counts;
      job.extractionRejected = loaded.extractionRejected;
      job.lastError = undefined;
    }

    const rejected: Array<{ row: number; reason: string }> = job.extractionRejected.map((item) => ({
      row: item.row,
      reason: item.reason,
    }));
    let wouldCreate = 0;
    let wouldSkipExisting = 0;
    const seenCnpjs = new Set<string>();
    const seenDomains = new Set<string>();
    const seenNames = new Set<string>();

    for (const [index, row] of job.rows.entries()) {
      const name = row.name.trim();
      if (!name) {
        rejected.push({ row: index + 1, reason: "Missing name" });
        continue;
      }
      if (name.length > ACCOUNT_NAME_MAX_LENGTH) {
        rejected.push({ row: index + 1, reason: "Name too long" });
        continue;
      }
      const rawCnpj = row.cnpj?.trim();
      const cnpj = rawCnpj ? normalizeCnpj(rawCnpj) : null;
      if (rawCnpj && !cnpj) {
        rejected.push({ row: index + 1, reason: "Invalid CNPJ" });
        continue;
      }
      const domain = row.domain?.trim() ? normalizeDomain(row.domain) : null;
      if (row.domain?.trim() && !domain) {
        rejected.push({ row: index + 1, reason: "Invalid website" });
        continue;
      }
      const contactName = row.contactName?.trim();
      const contactEmail = row.contactEmail?.trim().toLowerCase();
      if (contactName && contactName.length > 200) {
        rejected.push({ row: index + 1, reason: "Contact name too long" });
        continue;
      }
      if (!contactName && (contactEmail || row.contactPhone?.trim() || row.contactRole?.trim())) {
        rejected.push({ row: index + 1, reason: "Contact without a name" });
        continue;
      }
      if (contactEmail && !IMPORT_EMAIL_REGEX.test(contactEmail)) {
        rejected.push({ row: index + 1, reason: "Invalid e-mail" });
        continue;
      }

      const nameKey = name.toLowerCase();
      if (
        (cnpj && seenCnpjs.has(cnpj)) ||
        (domain && seenDomains.has(domain)) ||
        (!domain && !cnpj && seenNames.has(nameKey))
      ) {
        wouldSkipExisting += 1;
        continue;
      }

      let existing: { id: string } | null = null;
      if (cnpj) {
        existing = await deps.prisma.targetAccount.findFirst({
          where: { spaceId: input.spaceId, legalIdentifier: cnpj },
          select: { id: true },
        });
      }
      if (!existing && domain) {
        existing = await deps.prisma.targetAccount.findFirst({
          where: { spaceId: input.spaceId, domain },
          select: { id: true },
        });
      }
      if (!existing && !domain) {
        existing = await deps.prisma.targetAccount.findFirst({
          where: {
            spaceId: input.spaceId,
            name: { equals: name, mode: "insensitive" },
            domain: null,
          },
          select: { id: true },
        });
      }

      if (cnpj) seenCnpjs.add(cnpj);
      if (domain) seenDomains.add(domain);
      if (!domain && !cnpj) seenNames.add(nameKey);

      if (existing) wouldSkipExisting += 1;
      else wouldCreate += 1;
    }

    job.dryRunCompleted = true;
    job.preview = {
      created: wouldCreate,
      ignored: wouldSkipExisting,
      rejected: rejected.length,
    };
    job.previewRejected = rejected;
    transitionAccountImportJob(job, "ready");
    await store.save(job, input.runId);
    await emitProgress(job);

    return {
      dryRun: true,
      jobId: job.jobId,
      state: job.state,
      status: job.state,
      transitions: [...job.transitions],
      sourceFormat: job.sourceFormat,
      sourcesProcessed: job.sourcesProcessed,
      totalRows: job.rows.length,
      counts: { ...job.counts },
      preview: { ...job.preview },
      wouldCreate,
      wouldSkipExisting,
      rejected,
      cnpjs: [...job.cnpjs],
      progressMessage: formatImportJobProgress(job),
    };
  }

  // Mandatory dry-run before mutation: refuse commit when dry-run was not completed for this job.
  if (!existingJob?.dryRunCompleted) {
    return {
      dryRun: false,
      jobId: jobId || undefined,
      state: existingJob?.state ?? "queued",
      status: existingJob?.state ?? "queued",
      dryRunRequired: true,
      error:
        "Dry-run preview is required before committing an import. Call accounts_import with dryRun=true first to inspect created/ignored/rejected counts, then call again with dryRun=false.",
    };
  }

  const job = existingJob;
  const resumed = job.processedUpToIndex > 0 || job.state === "importing" || job.state === "failed";
  job.lastError = undefined;
  transitionAccountImportJob(job, "importing");
  await store.save(job, input.runId);
  await emitProgress(job);

  try {
    const result = await importAccounts(
      deps.prisma,
      input.spaceId,
      job.rows,
      {
        createdByBotId: input.createdByBotId ?? null,
        createdByUserId: input.createdByUserId,
      },
      {
        startIndex: job.processedUpToIndex,
        initialResult: job.progressResult,
        onRowProcessed: async (nextIndex, snapshot) => {
          job.processedUpToIndex = nextIndex;
          job.progressResult = snapshot;
          job.updatedAt = new Date().toISOString();
          await store.save(job, input.runId);
          if (nextIndex === job.rows.length || nextIndex % 10 === 0) {
            await emitProgress(job);
          }
        },
      },
    );
    job.processedUpToIndex = job.rows.length;
    job.progressResult = result;
    job.finalResult = result;
    transitionAccountImportJob(job, "completed");
    await store.save(job, input.runId);
    await emitProgress(job);

    if (result.created > 0 || result.contactsCreated > 0) {
      await changed(deps, input.spaceId);
    }
    return {
      dryRun: false,
      jobId: job.jobId,
      state: job.state,
      status: job.state,
      transitions: [...job.transitions],
      idempotentReplay: false,
      resumed,
      counts: { ...job.counts },
      extractionRejected: [...job.extractionRejected],
      progressMessage: formatImportJobProgress(job),
      ...result,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    job.lastError = message;
    transitionAccountImportJob(job, "failed");
    await store.save(job, input.runId);
    await emitProgress(job);
    return {
      dryRun: false,
      jobId: job.jobId,
      state: job.state,
      status: job.state,
      transitions: [...job.transitions],
      resumable: true,
      processedRows: job.processedUpToIndex,
      totalValidRows: job.rows.length,
      counts: { ...job.counts },
      partialResult: { ...job.progressResult },
      error: message,
      progressMessage: formatImportJobProgress(job),
    };
  }
}
