import type {
  AccountLocation,
  AddCandidateInput,
  AddCandidateResult,
  Candidate,
  CandidateStatus,
  Evidence,
  Exclusion,
  LgpdKind,
} from "@althius/contracts";
import {
  AccountLocationSchema,
  CANDIDATE_SOURCES,
  CANDIDATE_STATUSES,
  CandidateProfileSchema,
  CompanyRegistrySchema,
  cnpjRootOf,
  EvidenceSchema,
  LGPD_ACCEPTANCE_FRESH_MS,
  mergeCandidateProfiles,
  mergeLocation,
  normalizeCnpj,
  normalizeDomain,
  normalizePostalCode,
  sanitizeCandidateProfile,
  splitCityPlace,
  TAX_REGIMES,
} from "@althius/contracts";
import { createAccountWithDomain, createSignal } from "./accounts.js";
import type {
  DiscoveryCandidate as CandidateRow,
  DiscoveryExclusion as ExclusionRow,
  PrismaClient,
} from "./client.js";

type Db = Pick<
  PrismaClient,
  | "discoveryCandidate"
  | "discoveryExclusion"
  | "targetAccount"
  | "targetAccountSignal"
  | "lgpdAcceptance"
>;

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

const coerceStatus = (value: string): CandidateStatus =>
  CANDIDATE_STATUSES.find((status) => status === value) ?? "new";

export function toCandidateDto(row: CandidateRow): Candidate {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    legalIdentifier: row.legalIdentifier,
    segment: row.segment,
    location: AccountLocationSchema.safeParse(row.location).data ?? null,
    evidence: EvidenceSchema.safeParse(row.evidence).data ?? null,
    profile: CandidateProfileSchema.safeParse(row.profile).data ?? null,
    reason: row.reason,
    description: row.description ?? null,
    employees: row.employees ?? null,
    taxRegime: TAX_REGIMES.find((regime) => regime === row.taxRegime) ?? null,
    source: CANDIDATE_SOURCES.find((source) => source === row.source) ?? "bot",
    roundId: row.roundId ?? null,
    status: coerceStatus(row.status),
    accountId: row.accountId,
    createdByBotId: row.createdByBotId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toExclusionDto(row: ExclusionRow): Exclusion {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    cnpjRoot: row.cnpjRoot,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listCandidateRows(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  status?: CandidateStatus,
  limit = 500,
) {
  return prisma.discoveryCandidate.findMany({
    where: { spaceId, ...(status ? { status } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

/** The identifiers a company is recognized by: its site and its CNPJ root (every branch shares the root). */
function identifiersOf(input: { domain?: string | null; cnpj?: string | null }) {
  const domain = input.domain ? normalizeDomain(input.domain) : null;
  const legalIdentifier = input.cnpj ? normalizeCnpj(input.cnpj) : null;
  return { domain, legalIdentifier, cnpjRoot: cnpjRootOf(legalIdentifier ?? input.cnpj) };
}

const either = (domain: string | null, cnpjRoot: string | null) => [
  ...(domain ? [{ domain }] : []),
  ...(cnpjRoot ? [{ cnpjRoot }] : []),
];

/**
 * Proposes a company. It is not added when the workspace excluded it (or another branch of it), when it is already an
 * account, or when it is already a candidate: those cases are answered, so a bot that keeps finding the same
 * company learns to stop proposing it.
 */
export async function addCandidate(
  prisma: Db,
  spaceId: string,
  input: AddCandidateInput,
  creator: Creator & { source: "bot" | "manual" | "round" | "descoberta" },
): Promise<AddCandidateResult | { error: string }> {
  if (input.domain && !normalizeDomain(input.domain)) {
    return { error: "domain must look like acme.com." };
  }
  if (input.cnpj && !cnpjRootOf(input.cnpj)) return { error: "The CNPJ must have 14 digits." };
  const { domain, legalIdentifier, cnpjRoot } = identifiersOf(input);
  const keys = either(domain, cnpjRoot);

  if (keys.length > 0) {
    const excluded = await prisma.discoveryExclusion.findFirst({
      where: { spaceId, OR: keys },
    });
    if (excluded) {
      const inRound = await tagRound(prisma, spaceId, keys, input.roundId);
      return { result: "excluded", candidate: null, ...(inRound ? { inRound } : {}) };
    }

    const account = await prisma.targetAccount.findFirst({
      where: {
        spaceId,
        OR: [
          ...(domain ? [{ domain }] : []),
          ...(cnpjRoot ? [{ legalIdentifier: { startsWith: cnpjRoot } }] : []),
        ],
      },
      select: { id: true, assignedUserId: true },
    });
    if (account) {
      // The company is already an account: what a search found about it is a new signal on that account.
      const signalAdded = input.evidence
        ? await addEvidenceSignal(prisma, spaceId, account.id, input.evidence, creator)
        : false;
      const inRound = await tagRound(prisma, spaceId, keys, input.roundId);
      return {
        result: "in_accounts",
        candidate: null,
        assignedUserId: account.assignedUserId,
        ...(input.evidence ? { signalAdded } : {}),
        ...(inRound ? { inRound } : {}),
      };
    }

    const dismissed = await prisma.discoveryCandidate.findFirst({
      where: { spaceId, OR: keys, status: "dismissed" },
      orderBy: [{ decidedAt: "desc" }, { updatedAt: "desc" }],
    });
    if (dismissed) {
      const decided = dismissed.decidedAt ?? dismissed.updatedAt;
      if (decided && Date.now() - decided.getTime() <= 90 * 24 * 60 * 60 * 1000) {
        return { result: "dismissed_recent", candidate: null };
      }
    }

    const existing = await prisma.discoveryCandidate.findFirst({
      where: {
        spaceId,
        OR: keys,
        ...(input.roundId ? { roundId: input.roundId } : {}),
      },
    });
    if (existing) {
      const refreshed = await requalifyExisting(prisma, spaceId, existing, input);
      const inRound = Boolean(input.roundId) && refreshed.roundId === input.roundId;
      return {
        result: "exists",
        candidate: toCandidateDto(refreshed),
        ...(inRound ? { inRound: true } : {}),
      };
    }
  } else {
    const cleanName = input.name.trim();
    const excludedByName = await prisma.discoveryExclusion.findFirst({
      where: { spaceId, name: cleanName },
    });
    if (excludedByName) {
      return { result: "excluded", candidate: null };
    }
    const accountByName = await prisma.targetAccount.findFirst({
      where: { spaceId, name: cleanName },
      select: { id: true, assignedUserId: true },
    });
    if (accountByName) {
      const signalAdded = input.evidence
        ? await addEvidenceSignal(prisma, spaceId, accountByName.id, input.evidence, creator)
        : false;
      return {
        result: "in_accounts",
        candidate: null,
        assignedUserId: accountByName.assignedUserId,
        ...(input.evidence ? { signalAdded } : {}),
      };
    }
    const existingByName = await prisma.discoveryCandidate.findFirst({
      where: { spaceId, name: cleanName, ...(input.roundId ? { roundId: input.roundId } : {}) },
    });
    if (existingByName) {
      const refreshed = await requalifyExisting(prisma, spaceId, existingByName, input);
      return {
        result: "exists",
        candidate: toCandidateDto(refreshed),
        ...(input.roundId && refreshed.roundId === input.roundId ? { inRound: true } : {}),
      };
    }
  }

  const normalizedCity = input.location?.city ? splitCityPlace(input.location.city) : undefined;
  const location = input.location
    ? AccountLocationSchema.parse({
        ...Object.fromEntries(
          Object.entries(input.location).filter(
            ([, value]) => value !== undefined && value !== null && value !== "",
          ),
        ),
        ...(normalizedCity?.name ? { city: normalizedCity.name } : {}),
        ...(!input.location.state && normalizedCity?.state ? { state: normalizedCity.state } : {}),
        ...(normalizePostalCode(input.location.postalCode)
          ? { postalCode: normalizePostalCode(input.location.postalCode) as string }
          : {}),
        source: "manual",
      })
    : null;
  try {
    const row = await prisma.discoveryCandidate.create({
      data: {
        spaceId,
        name: input.name,
        domain,
        legalIdentifier,
        cnpjRoot,
        segment: input.segment || null,
        reason: input.reason || null,
        roundId: input.roundId ?? null,
        description: input.description || null,
        employees: input.employees ?? null,
        taxRegime: input.taxRegime ?? null,
        location: location ?? undefined,
        evidence: input.evidence ?? undefined,
        profile: sanitizeCandidateProfile(input.profile) ?? undefined,
        source: creator.source,
        createdByBotId: creator.createdByBotId ?? null,
        createdByUserId: creator.createdByUserId ?? null,
      },
    });
    return { result: "added", candidate: toCandidateDto(row) };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Two proposals at once for the same company: the second reads the first.
    const inRound = await tagRound(prisma, spaceId, keys, input.roundId);
    const winner = await prisma.discoveryCandidate.findFirst({
      where: { spaceId, OR: keys, ...(input.roundId ? { roundId: input.roundId } : {}) },
    });
    return {
      result: "exists",
      candidate: winner ? toCandidateDto(winner) : null,
      ...(inRound ? { inRound } : {}),
    };
  }
}

/**
 * A search keeps its own rows. A company already found in another search is added again for this
 * search, so one run cannot take results from another. Workspace exclusions and accounts still apply.
 */

/** Updates a still-open candidate with this search\'s qualification, CNPJ and evidence. Sent or dismissed rows only move rounds. */
async function requalifyExisting(
  prisma: Db,
  spaceId: string,
  existing: CandidateRow,
  input: AddCandidateInput & { roundId?: string | null },
): Promise<CandidateRow> {
  const data: Record<string, unknown> = {};
  if (input.roundId && !existing.roundId) data.roundId = input.roundId;
  if (existing.status === "new") {
    const ids = identifiersOf(input);
    if (ids.legalIdentifier && !existing.legalIdentifier) {
      data.legalIdentifier = ids.legalIdentifier;
      if (ids.cnpjRoot) data.cnpjRoot = ids.cnpjRoot;
    }
    if (input.profile)
      data.profile =
        mergeCandidateProfiles(existing.profile, input.profile) ??
        sanitizeCandidateProfile(input.profile);
    if (input.evidence) data.evidence = input.evidence;
    if (input.location)
      data.location = existing.location
        ? { ...(existing.location as object), ...input.location }
        : input.location;
    if (input.domain && !existing.domain) data.domain = ids.domain;
  }
  if (Object.keys(data).length === 0) return existing;
  try {
    await prisma.discoveryCandidate.updateMany({
      where: { id: existing.id, spaceId, ...(existing.status === "new" ? { status: "new" } : {}) },
      data,
    });
    return { ...existing, ...data };
  } catch {
    // A late unique conflict on cnpjRoot must not hide that the company already exists.
    if (input.roundId && data.roundId) {
      await tagRound(
        prisma,
        spaceId,
        either(existing.domain ?? null, existing.cnpjRoot ?? null),
        input.roundId,
      );
    }
    return { ...existing, ...(input.roundId ? { roundId: input.roundId } : {}) };
  }
}

async function tagRound(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  keys: ReturnType<typeof either>,
  roundId: string | undefined,
): Promise<boolean> {
  if (!roundId || keys.length === 0) return false;
  const { count } = await prisma.discoveryCandidate.updateMany({
    where: {
      spaceId,
      AND: [{ OR: keys }, { OR: [{ roundId }, { roundId: null }] }],
    },
    data: { roundId },
  });
  return count > 0;
}

/** The signal of an account, from what a search found. The same evidence on the same account is one signal. */
async function addEvidenceSignal(
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal">,
  spaceId: string,
  accountId: string,
  evidence: Evidence,
  creator: Creator,
): Promise<boolean> {
  const result = await createSignal(
    prisma,
    spaceId,
    {
      accountId,
      phrase: evidence.phrase,
      source: evidence.source,
      typeId: evidence.typeId,
      ...(evidence.url ? { evidenceUrl: evidence.url } : {}),
      ...(evidence.publishedAt ? { publishedAt: evidence.publishedAt } : {}),
      dedupeKey: `${evidence.typeId}:${evidence.url ?? evidence.phrase}`.slice(0, 200),
    },
    creator,
  );
  return result.ok && result.duplicate !== true;
}

export type DecisionResult<T> = { ok: true; value: T } | { ok: false; error: string };
const NOT_FOUND = "Candidate not found.";

/** Moves a candidate out of `new` (or `dismissed`), once: a second decision on it finds nothing to claim. */
async function claim(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  id: string,
  from: CandidateStatus[],
  data: { status: CandidateStatus; decidedByUserId: string; accountId?: string },
  now: Date,
) {
  const { count } = await prisma.discoveryCandidate.updateMany({
    where: { id, spaceId, status: { in: from } },
    data: { ...data, decidedAt: now },
  });
  return count > 0;
}

/** Sends the company to Accounts: an account with its site, CNPJ and address, and the candidate marked sent. */
export async function sendCandidateToAccounts(
  prisma: Db,
  spaceId: string,
  id: string,
  userId: string,
  now = new Date(),
): Promise<DecisionResult<{ accountId: string }>> {
  const row = await prisma.discoveryCandidate.findFirst({ where: { id, spaceId } });
  if (!row) return { ok: false, error: NOT_FOUND };
  const previous = coerceStatus(row.status);
  if (
    !(await claim(
      prisma,
      spaceId,
      id,
      ["new", "dismissed"],
      { status: "sent", decidedByUserId: userId },
      now,
    ))
  ) {
    return { ok: false, error: "This candidate was already decided." };
  }
  try {
    const domain = row.domain ? normalizeDomain(row.domain) : null;
    const cnpj = row.legalIdentifier ? normalizeCnpj(row.legalIdentifier) : null;
    const existing = await prisma.targetAccount.findFirst({
      where: {
        spaceId,
        OR: [...(domain ? [{ domain }] : []), ...(cnpj ? [{ legalIdentifier: cnpj }] : [])],
      },
    });
    // What the candidate knows about the company is kept on the account, and nothing already there is overwritten.
    const found = AccountLocationSchema.safeParse(row.location).data;
    const profile = CandidateProfileSchema.safeParse(row.profile).data;
    const existingRegistry = existing
      ? CompanyRegistrySchema.safeParse(existing.registryData).data
      : null;
    const size = profile?.size ?? existingRegistry?.size;
    const hasRegistryUpdates =
      Boolean(size) ||
      Boolean(profile?.cnae) ||
      Boolean(profile?.phone) ||
      Boolean(profile?.rating !== undefined) ||
      Boolean(profile?.reviews !== undefined) ||
      Boolean(profile?.openedAt) ||
      Boolean(profile?.simples !== undefined) ||
      Boolean(profile?.mei !== undefined) ||
      Boolean(found?.city) ||
      Boolean(found?.state) ||
      Boolean(found?.district) ||
      Boolean(found?.street) ||
      Boolean(existingRegistry);

    const registryData = hasRegistryUpdates
      ? {
          legalName: existingRegistry?.legalName ?? existing?.name ?? row.name,
          status: existingRegistry?.status ?? profile?.registryStatus ?? "ATIVA",
          ...(existingRegistry ?? {}),
          ...(size ? { size } : {}),
          ...(profile?.cnae && !existingRegistry?.cnaeCode
            ? { cnaeCode: profile.cnae.code, mainActivity: profile.cnae.description }
            : {}),
          ...(profile?.openedAt && !existingRegistry?.openedAt
            ? { openedAt: profile.openedAt }
            : {}),
          ...(profile?.simples !== undefined && existingRegistry?.simples === undefined
            ? { simples: profile.simples }
            : {}),
          ...(profile?.mei !== undefined && existingRegistry?.mei === undefined
            ? { mei: profile.mei }
            : {}),
          ...(profile?.phone && !existingRegistry?.phone ? { phone: profile.phone } : {}),
          ...(profile?.rating !== undefined && existingRegistry?.rating === undefined
            ? { rating: profile.rating }
            : {}),
          ...(profile?.reviews !== undefined && existingRegistry?.reviews === undefined
            ? { reviews: profile.reviews }
            : {}),
          ...(profile?.mapsUrl && !existingRegistry?.mapsUrl ? { mapsUrl: profile.mapsUrl } : {}),
          ...(profile?.category && !existingRegistry?.category
            ? { category: profile.category }
            : {}),
          ...(profile?.instagram && !existingRegistry?.instagram
            ? { instagram: profile.instagram }
            : {}),
          ...(found?.city && !existingRegistry?.city ? { city: found.city } : {}),
          ...(found?.state && !existingRegistry?.state ? { state: found.state } : {}),
          ...(found?.district && !existingRegistry?.district ? { district: found.district } : {}),
          ...(found?.street && !existingRegistry?.street ? { street: found.street } : {}),
          ...(found?.number && !existingRegistry?.number ? { number: found.number } : {}),
          ...(found?.complement && !existingRegistry?.complement
            ? { complement: found.complement }
            : {}),
          ...(found?.postalCode && !existingRegistry?.postalCode
            ? { postalCode: found.postalCode }
            : {}),
        }
      : undefined;

    const account =
      existing ??
      (await createAccountWithDomain(prisma, {
        spaceId,
        name: row.name,
        domain: row.domain,
        legalIdentifier: cnpj,
        location: found ?? undefined,
        registryData,
        segment: row.segment,
        stage: "discovery",
        createdByUserId: userId,
        assignedUserId: userId,
      }));
    const kept = AccountLocationSchema.safeParse(account.location).data ?? null;

    await prisma.targetAccount.updateMany({
      where: { id: account.id, spaceId },
      data: {
        ...(row.domain && !account.domain ? { domain: row.domain } : {}),
        ...(row.legalIdentifier && !account.legalIdentifier
          ? { legalIdentifier: row.legalIdentifier }
          : {}),
        ...(row.segment && !account.segment ? { segment: row.segment } : {}),
        ...(found ? { location: mergeLocation(kept, found) } : {}),
        ...(registryData ? { registryData } : {}),
      },
    });
    // The signal that brought the company comes with it, so the account starts with its reason.
    const evidence = EvidenceSchema.safeParse(row.evidence).data;
    if (evidence) {
      await addEvidenceSignal(prisma, spaceId, account.id, evidence, { createdByUserId: userId });
    }
    await prisma.discoveryCandidate.updateMany({
      where: { id, spaceId },
      data: { accountId: account.id },
    });
    return { ok: true, value: { accountId: account.id } };
  } catch (error) {
    // Put it back so the person can try again.
    await prisma.discoveryCandidate.updateMany({
      where: { id, spaceId, status: "sent", accountId: null },
      data: { status: previous, decidedAt: null, decidedByUserId: null },
    });
    throw error;
  }
}

export async function dismissCandidate(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  id: string,
  userId: string,
  now = new Date(),
): Promise<DecisionResult<true>> {
  const row = await prisma.discoveryCandidate.findFirst({ where: { id, spaceId } });
  if (!row) return { ok: false, error: NOT_FOUND };
  const claimed = await claim(
    prisma,
    spaceId,
    id,
    ["new"],
    { status: "dismissed", decidedByUserId: userId },
    now,
  );
  return claimed
    ? { ok: true, value: true }
    : { ok: false, error: "This candidate was already decided." };
}

/**
 * Excludes the company: it and its branches (same CNPJ root), or its site, are never proposed again. A company with
 * neither a site nor a CNPJ cannot be recognized later, so there is nothing to keep.
 */
export async function excludeCandidate(
  prisma: Db,
  spaceId: string,
  id: string,
  userId: string,
  now = new Date(),
): Promise<DecisionResult<true>> {
  const row = await prisma.discoveryCandidate.findFirst({ where: { id, spaceId } });
  if (!row) return { ok: false, error: NOT_FOUND };
  if (!row.domain && !row.cnpjRoot) {
    return { ok: false, error: "Add the site or the CNPJ first, so it can be recognized." };
  }
  const claimed = await claim(
    prisma,
    spaceId,
    id,
    ["new", "dismissed"],
    { status: "excluded", decidedByUserId: userId },
    now,
  );
  if (!claimed) return { ok: false, error: "This candidate was already decided." };
  try {
    await prisma.discoveryExclusion.create({
      data: {
        spaceId,
        name: row.name,
        domain: row.domain,
        cnpjRoot: row.cnpjRoot,
        createdByUserId: userId,
      },
    });
  } catch (error) {
    // Already excluded through its other identifier: the exclusion stands.
    if (!isUniqueViolation(error)) throw error;
  }
  return { ok: true, value: true };
}

export async function listExclusionRows(
  prisma: Pick<PrismaClient, "discoveryExclusion">,
  spaceId: string,
  limit = 500,
) {
  return prisma.discoveryExclusion.findMany({
    where: { spaceId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

/** Lets the company be proposed again: the exclusion goes, and a candidate it had excluded is new again. */
export async function restoreExclusion(
  prisma: Db,
  spaceId: string,
  id: string,
): Promise<DecisionResult<true>> {
  const row = await prisma.discoveryExclusion.findFirst({ where: { id, spaceId } });
  if (!row) return { ok: false, error: "Exclusion not found." };
  await prisma.discoveryExclusion.deleteMany({ where: { id, spaceId } });
  const keys = either(row.domain, row.cnpjRoot);
  if (keys.length > 0) {
    await prisma.discoveryCandidate.updateMany({
      where: { spaceId, status: "excluded", OR: keys },
      data: { status: "new", decidedAt: null, decidedByUserId: null },
    });
  }
  return { ok: true, value: true };
}

type LgpdKey = { spaceId: string; userId: string; kind: LgpdKind; version: string };

async function acceptanceOf(prisma: Pick<PrismaClient, "lgpdAcceptance">, input: LgpdKey) {
  return prisma.lgpdAcceptance.findFirst({
    where: {
      spaceId: input.spaceId,
      userId: input.userId,
      kind: input.kind,
      termVersion: input.version,
    },
    select: { remember: true, acceptedAt: true },
  });
}

/** Whether the person asked not to be shown this version of the term again. The screen skips the pop-up then. */
export async function hasRememberedLgpd(
  prisma: Pick<PrismaClient, "lgpdAcceptance">,
  input: LgpdKey,
): Promise<boolean> {
  return (await acceptanceOf(prisma, input))?.remember === true;
}

/**
 * Whether the action may go ahead under the term: the person asked not to be shown it again, or agreed moments ago for
 * this very action. An older agreement made without that request does not cover a new action.
 */
export async function isLgpdCovered(
  prisma: Pick<PrismaClient, "lgpdAcceptance">,
  input: LgpdKey,
  now = new Date(),
): Promise<boolean> {
  const found = await acceptanceOf(prisma, input);
  if (!found) return false;
  return found.remember || now.getTime() - found.acceptedAt.getTime() <= LGPD_ACCEPTANCE_FRESH_MS;
}

/** Records the agreement as proof: who, where, which version, when, and how many times. */
export async function recordLgpdAcceptance(
  prisma: Pick<PrismaClient, "lgpdAcceptance">,
  input: LgpdKey & { remember: boolean },
  now = new Date(),
): Promise<void> {
  await prisma.lgpdAcceptance.upsert({
    where: {
      spaceId_userId_kind_termVersion: {
        spaceId: input.spaceId,
        userId: input.userId,
        kind: input.kind,
        termVersion: input.version,
      },
    },
    create: {
      spaceId: input.spaceId,
      userId: input.userId,
      kind: input.kind,
      termVersion: input.version,
      acceptedAt: now,
      remember: input.remember,
    },
    update: {
      acceptedAt: now,
      acceptCount: { increment: 1 },
      ...(input.remember ? { remember: true } : {}),
    },
  });
}

/** Saves the address of a candidate. What is already there is kept and the lookup only fills what is empty. */
export async function locateCandidate(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  id: string,
  found: Partial<AccountLocation>,
) {
  const row = await prisma.discoveryCandidate.findFirst({ where: { id, spaceId } });
  if (!row) return null;
  const location = mergeLocation(AccountLocationSchema.safeParse(row.location).data ?? null, found);
  await prisma.discoveryCandidate.updateMany({ where: { id, spaceId }, data: { location } });
  return prisma.discoveryCandidate.findFirst({ where: { id, spaceId } });
}
