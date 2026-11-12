import type { AccountStage } from "@althius/contracts";
import {
  AddCandidateInput,
  AddSignalInput,
  AssignableAccountStageSchema,
  CRM_STAGE,
  CreateAccountInput,
  CreateContactInput,
  CreateInteractionInput,
  CreateRoundInput,
  discoveryCredits,
  MarkInCrmInput,
  normalizeCnpj,
  normalizeDomain,
  UpdateAccountInput,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  addCandidate,
  createAccount,
  createContact,
  createInteraction,
  createRound,
  createSignal,
  enrichAccount,
  getPlatformCredits,
  listAccountRows,
  listContactRows,
  listInteractionRows,
  listRoundRows,
  markAccountInCrm,
  requestRoundRun,
  toAccountDetailDto,
  toAccountDto,
  toContactDto,
  toInteractionDto,
  toRoundDto,
  updateAccount,
} from "@althius/db";
import { isGenericContactName } from "./committee-tools.js";

/**
 * Checks whether public registry data / candidate match safely belongs to the target account,
 * preventing homônima mismatches when enriching with CNPJ or company size.
 */
export function isConfidentCompanyMatch(
  account: {
    name: string;
    domain?: string | null;
    legalIdentifier?: string | null;
    location?: { city?: string | null; state?: string | null } | null;
    registryData?: { legalName?: string | null; tradeName?: string | null } | null;
  },
  candidate: {
    cnpj?: string | null;
    name?: string | null;
    legalName?: string | null;
    tradeName?: string | null;
    domain?: string | null;
    city?: string | null;
    state?: string | null;
  },
): boolean {
  if (account.legalIdentifier && candidate.cnpj) {
    const accCnpj = normalizeCnpj(account.legalIdentifier);
    const candCnpj = normalizeCnpj(candidate.cnpj);
    if (accCnpj && candCnpj) return accCnpj === candCnpj;
  }

  if (account.domain && candidate.domain) {
    const accDomain = normalizeDomain(account.domain);
    const candDomain = normalizeDomain(candidate.domain);
    if (accDomain && candDomain) {
      if (
        accDomain === candDomain ||
        accDomain.endsWith(`.${candDomain}`) ||
        candDomain.endsWith(`.${accDomain}`)
      ) {
        return true;
      }
      return false;
    }
  }

  const accState = account.location?.state?.toUpperCase();
  const candState = candidate.state?.toUpperCase();
  if (accState && candState && accState !== candState) {
    return false;
  }

  const foldStr = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ");
  const compactStr = (s: string) => foldStr(s).replace(/\s+/g, "");

  const cAccName = compactStr(account.name);
  const cAccLegal = account.registryData?.legalName
    ? compactStr(account.registryData.legalName)
    : "";
  const cCandName = candidate.name ? compactStr(candidate.name) : "";
  const cCandLegal = candidate.legalName ? compactStr(candidate.legalName) : "";
  const cCandTrade = candidate.tradeName ? compactStr(candidate.tradeName) : "";

  if (cAccName) {
    if (
      cCandName &&
      (cAccName === cCandName || cCandName.includes(cAccName) || cAccName.includes(cCandName))
    ) {
      return true;
    }
    if (
      cCandTrade &&
      (cAccName === cCandTrade || cCandTrade.includes(cAccName) || cAccName.includes(cCandTrade))
    ) {
      return true;
    }
    if (
      cCandLegal &&
      (cAccName === cCandLegal || cCandLegal.includes(cAccName) || cAccLegal.includes(cCandLegal))
    ) {
      return true;
    }
  }

  if (
    cAccLegal &&
    (cAccLegal === cCandLegal || cAccLegal === cCandTrade || cCandLegal.includes(cAccLegal))
  ) {
    return true;
  }

  const COMMON = new Set([
    "ltda",
    "sa",
    "eireli",
    "me",
    "epp",
    "comercio",
    "industria",
    "servicos",
    "brasil",
    "grupo",
    "cia",
    "de",
    "da",
    "do",
    "em",
    "e",
  ]);

  const wordsOf = (s: string) =>
    foldStr(s)
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !COMMON.has(w));

  const accWords = new Set([
    ...wordsOf(account.name),
    ...(account.registryData?.legalName ? wordsOf(account.registryData.legalName) : []),
  ]);
  const candWords = [
    ...(candidate.name ? wordsOf(candidate.name) : []),
    ...(candidate.tradeName ? wordsOf(candidate.tradeName) : []),
    ...(candidate.legalName ? wordsOf(candidate.legalName) : []),
  ];

  if (accWords.size > 0 && candWords.some((w) => accWords.has(w))) {
    return true;
  }

  if (candidate.cnpj && !account.legalIdentifier && !candidate.domain && !candidate.state) {
    return true;
  }

  return false;
}

export type AccountToolDeps = {
  prisma: PrismaClient;
  /** Tells the open screens that the space's accounts changed. */
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  runDiscovery?: (() => Promise<unknown>) | undefined;
  reconcileDiscovery?: (() => Promise<unknown>) | undefined;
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
  return { account: toAccountDto(result.value, new Date()) };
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
        creditsPerRun: discoveryCredits({ requested: round.maxResults }).estimate,
        frequency: round.frequency,
        enabled: round.enabled,
        lastRun: round.lastRunStatus,
        waitingToRun: round.runRequested,
      };
    }),
  };
}

/** Where the companies a search found are shown, in the app. */
const DISCOVERY_VIEW = "/app/contas?tab=discovery";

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

  const actualCredits = discoveryCredits({ requested: row.maxResults }).estimate;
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
  if (typeof deps.runDiscovery === "function") {
    await deps.runDiscovery().catch(() => undefined);
  } else if (typeof deps.reconcileDiscovery === "function") {
    await deps.reconcileDiscovery().catch(() => undefined);
  }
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
  const updated = await deps.prisma.discoveryRound.findUnique?.({ where: { id: row.id } });
  const found = updated?.lastRunFound ?? row.lastRunFound ?? 0;

  return {
    ok: true,
    roundId: row.id,
    name: row.name,
    found,
    status: updated?.lastRunStatus ?? row.lastRunStatus ?? "ok",
    since,
    view: DISCOVERY_VIEW,
    note: `The search “${row.name}” ran now. Its companies appear in Discovery and in this chat.`,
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
            "Company data does not match the account's verified domain or location without ambiguity.",
        };
      }
    }
  }

  const result = await updateAccount(deps.prisma, input.spaceId, {
    ...parsed.data,
    ...stage,
    size: input.size,
    city: input.city,
    state: input.state,
  });
  if (!result.ok) return { error: result.error };
  await changed(deps, input.spaceId);
  return { account: toAccountDto(result.value, new Date()) };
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
  input: { spaceId: string; accountId: string },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { id: true },
  });
  if (!account) return { error: "Account not found." };
  const rows = await listInteractionRows(deps.prisma, input.spaceId, input.accountId);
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
