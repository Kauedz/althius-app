import type {
  Account,
  AccountDetail,
  AccountLinkNetwork,
  AccountLinks,
  AccountLocation,
  AccountStage,
  AddSignalInput,
  CommitteeRole,
  CommitteeStatus,
  CompanyRegistry,
  Contact,
  ContactProvenance,
  CreateAccountInput,
  CreateContactInput,
  DecideContactInput,
  Fit,
  MarkInCrmInput,
  Signal,
  UpdateAccountInput,
  UpdateContactInput,
  WonCompany,
} from "@althius/contracts";
import {
  ACCOUNT_LINK_NETWORKS,
  AccountLocationSchema,
  COMMITTEE_ROLES,
  CONTACT_HANDLE_KINDS,
  CompanyRegistrySchema,
  ContactProvenanceSchema,
  CRM_STAGE,
  effectiveSignalDate,
  isReachableContact,
  isRegistrySignal,
  isSignalValid,
  locationFromRegistry,
  mergeLocation,
  mergeRegistryContacts,
  normalizeAccountLink,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeDomain,
  signalScore,
} from "@althius/contracts";
import type {
  TargetAccount as AccountRow,
  TargetContact as ContactRow,
  TargetContactHandle as HandleRow,
  TargetInteraction as InteractionRow,
  PrismaClient,
  TargetAccountSignal as SignalRow,
} from "./client.js";
import { isCnpjPlaceholderName, resolveCnpjAccountInfo } from "./cnpj-base.js";
import { emitFunnelEvent } from "./funnel-events.js";
import { Prisma } from "./generated/prisma/client.js";

const COMMITTEE_PREVIEW = 3;

export type AccountRowWithRelations = AccountRow & {
  contacts: (Pick<ContactRow, "id" | "name" | "photo" | "linkedinUrl" | "committeeStatus"> &
    Partial<Pick<ContactRow, "email" | "phone" | "whatsappStatus">> & {
      handles?: { kind: string; value: string }[];
    })[];
  signals: (Pick<SignalRow, "phrase" | "source" | "firedAt" | "typeId"> &
    Partial<Pick<SignalRow, "publishedAt" | "confidence" | "evidenceUrl">>)[];
  interactions: Pick<InteractionRow, "occurredAt">[];
  assignedUser?: { name: string } | null;
};

/** A discarded suggestion stays in the table, so the same e-mail is not suggested again, but out of every list. */
const notDiscarded = {
  OR: [{ committeeStatus: null }, { committeeStatus: { not: "discarded" } }],
} satisfies Prisma.TargetContactWhereInput;

const accountInclude = {
  contacts: {
    where: notDiscarded,
    select: {
      id: true,
      name: true,
      photo: true,
      linkedinUrl: true,
      email: true,
      phone: true,
      whatsappStatus: true,
      handles: { select: { kind: true, value: true } },
      committeeStatus: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  signals: {
    select: {
      phrase: true,
      source: true,
      firedAt: true,
      publishedAt: true,
      confidence: true,
      evidenceUrl: true,
      typeId: true,
    },
    orderBy: [{ firedAt: "desc" }, { id: "desc" }],
  },
  interactions: { select: { occurredAt: true }, orderBy: { occurredAt: "desc" }, take: 1 },
  assignedUser: { select: { name: true } },
} satisfies Prisma.TargetAccountInclude;

/** Unknown or legacy stage strings fall back to `discovery`, so an old row still renders. */
function coerceStage(value: string): AccountStage {
  const stages: readonly string[] = [
    "discovery",
    "hot",
    "fit",
    "reaching_out",
    "replied",
    "meeting",
    "no_show",
    "in_crm",
    "discarded",
  ];
  return stages.includes(value) ? (value as AccountStage) : "discovery";
}

function coerceCommitteeRole(value: string | null | undefined): CommitteeRole | null {
  return COMMITTEE_ROLES.find((role) => role === value) ?? null;
}

function coerceCommitteeStatus(value: string | null | undefined): CommitteeStatus | null {
  return value === "suggested" || value === "accepted" || value === "discarded" ? value : null;
}

function coerceFit(value: string | null): Fit | null {
  return value === "fit" || value === "not_fit" ? value : null;
}

/** A person added by hand or accepted is in the committee; a suggestion is not yet. */
const inCommittee = (contact: Pick<ContactRow, "committeeStatus">) =>
  contact.committeeStatus !== "suggested";

export function toAccountDto(row: AccountRowWithRelations, now: Date): Account {
  const last = row.signals.find((signal) => !isRegistrySignal(signal)) ?? null;
  const members = row.contacts.filter(inCommittee);
  const scorableSignals = row.signals.map((signal) => ({
    ...signal,
    firedAt: signal.firedAt.toISOString(),
    publishedAt: signal.publishedAt ? signal.publishedAt.toISOString() : null,
  }));
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    domain: row.domain,
    segment: row.segment,
    fit: coerceFit(row.fit),
    stage: coerceStage(row.stage),
    wonAt: row.wonAt ? row.wonAt.toISOString() : null,
    hotSignals: scorableSignals.filter(
      (signal) => isSignalValid(effectiveSignalDate(signal), now) && !isRegistrySignal(signal),
    ).length,
    signalScore: signalScore(scorableSignals, now).score,
    lastSignal: last
      ? { phrase: last.phrase, firedAt: last.firedAt.toISOString(), source: last.source }
      : null,
    lastContactAt: row.interactions[0]?.occurredAt.toISOString() ?? null,
    contactCount: members.length,
    reachableContactCount: members.filter((contact) => isReachableContact(contact)).length,
    committee: members.slice(0, COMMITTEE_PREVIEW).map((contact) => ({
      name: contact.name,
      photo: contact.photo ?? null,
    })),
    createdByBotId: row.createdByBotId,
    createdByUserId: row.createdByUserId,
    assignedUserId: row.assignedUserId ?? null,
    assignedUserName: row.assignedUser?.name ?? null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    nextStepAt: row.nextStepAt ? row.nextStepAt.toISOString() : null,
    nextStepNote: row.nextStepNote ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const LINK_NETWORK_NAMES: Record<AccountLinkNetwork, string> = {
  instagram: "Instagram",
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook",
};

/** What is stored for an account's profiles: an address, or null for one taken off; a network not here is absent. */
export function storedAccountLinks(
  value: unknown,
): Partial<Record<AccountLinkNetwork, string | null>> {
  const stored: Partial<Record<AccountLinkNetwork, string | null>> = {};
  if (!value || typeof value !== "object") return stored;
  for (const network of ACCOUNT_LINK_NETWORKS) {
    const entry = (value as Record<string, unknown>)[network];
    if (typeof entry === "string" && entry) stored[network] = entry;
    else if (entry === null) stored[network] = null;
  }
  return stored;
}

/**
 * The profiles an account shows: what a person wrote, and for a network they never touched what the company base found
 * for its CNPJ. One they took off stays off, so a profile that was found is not brought back.
 */
export function resolveAccountLinks(
  stored: unknown,
  found?: Partial<Record<AccountLinkNetwork, string | null | undefined>> | null,
): AccountLinks {
  const own = storedAccountLinks(stored);
  const links = { instagram: null, x: null, linkedin: null, facebook: null } as AccountLinks;
  for (const network of ACCOUNT_LINK_NETWORKS) {
    links[network] = network in own ? (own[network] ?? null) : found?.[network] || null;
  }
  return links;
}

export function toAccountDetailDto(
  row: AccountRowWithRelations & {
    createdByBot?: { name: string } | null;
    createdByUser?: { name: string } | null;
    assignedUser?: { name: string } | null;
  },
  now: Date,
): AccountDetail {
  return {
    ...toAccountDto(row, now),
    createdByName: row.createdByBot?.name ?? row.createdByUser?.name ?? null,
    assignedUserName: row.assignedUser?.name ?? null,
    legalIdentifier: row.legalIdentifier ?? null,
    registry: CompanyRegistrySchema.safeParse(row.registryData).data ?? null,
    location: AccountLocationSchema.safeParse(row.location).data ?? null,
    crmName: row.crmName ?? null,
    crmUrl: row.crmUrl ?? null,
    sentToCrmAt: row.sentToCrmAt ? row.sentToCrmAt.toISOString() : null,
    links: resolveAccountLinks(row.socialLinks),
  };
}

/** Puts the account In CRM. The date of the first send is kept; a later call only corrects the name or the link. */
export async function markAccountInCrm(
  prisma: Pick<PrismaClient, "targetAccount"> & Partial<Pick<PrismaClient, "funnelEvent">>,
  spaceId: string,
  input: MarkInCrmInput,
  now: Date = new Date(),
) {
  const before = await getAccountDetailRow(prisma, spaceId, input.id);
  if (!before) return null;
  await prisma.targetAccount.updateMany({
    where: { id: input.id, spaceId },
    data: {
      stage: CRM_STAGE,
      crmName: input.crmName,
      crmUrl: input.crmUrl ?? null,
      sentToCrmAt: before.sentToCrmAt ?? now,
    },
  });
  const after = await getAccountDetailRow(prisma, spaceId, input.id);
  if (after && before.stage !== CRM_STAGE) {
    await emitFunnelEvent(prisma, {
      spaceId,
      accountId: input.id,
      eventType: "account_stage_changed",
      factId: `${input.id}:${before.stage}->${CRM_STAGE}:${after.updatedAt.toISOString()}`,
      payload: { fromStage: coerceStage(before.stage), toStage: CRM_STAGE },
      occurredAt: after.updatedAt.toISOString(),
    });
  }
  return after;
}

/**
 * Keeps the CNPJ and what the registry said about it on the account. The registry's address fills the parts of the
 * location that are empty, so a correction typed by a person is never undone by a lookup.
 */
export async function setAccountRegistry(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
  cnpj: string,
  registry: CompanyRegistry,
) {
  const before = await getAccountDetailRow(prisma, spaceId, id);
  if (!before) return null;
  const found = locationFromRegistry(registry);
  const location = found
    ? mergeLocation(AccountLocationSchema.safeParse(before.location).data ?? null, found)
    : undefined;
  // A later lookup appends its phone and e-mail; the ones already there (from the Receita base) stay primary.
  const merged = mergeRegistryContacts(
    CompanyRegistrySchema.safeParse(before.registryData).data ?? null,
    registry,
    "registry",
  );
  const { count } = await prisma.targetAccount.updateMany({
    where: { id, spaceId },
    data: {
      legalIdentifier: cnpj,
      registryData: merged,
      ...(location ? { location } : {}),
    },
  });
  return count === 0 ? null : getAccountDetailRow(prisma, spaceId, id);
}

/** Saves the address a person typed (or confirmed from a CEP lookup): it is theirs, so its source is manual. */
export async function setAccountLocation(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
  location: AccountLocation | null,
) {
  const { count } = await prisma.targetAccount.updateMany({
    where: { id, spaceId },
    data: { location: location ?? Prisma.DbNull },
  });
  return count === 0 ? null : getAccountDetailRow(prisma, spaceId, id);
}

/** Forgets the CNPJ and what the registry said about it, so another can be looked up. */
export async function clearAccountRegistry(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
) {
  const { count } = await prisma.targetAccount.updateMany({
    where: { id, spaceId },
    data: { legalIdentifier: null, registryData: Prisma.DbNull },
  });
  return count === 0 ? null : getAccountDetailRow(prisma, spaceId, id);
}

/**
 * Disambiguates whether candidate facts (domain, CNPJ, size, location) confidently match an account
 * using domain, city/UF and company name/legalName before saving CNPJ/porte.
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

  // The same state is not enough: two companies of one name in two cities of a state are two companies.
  const accCity = account.location?.city ? compactStr(account.location.city) : "";
  const candCity = candidate.city ? compactStr(candidate.city) : "";
  if (accCity && candCity && accCity !== candCity) {
    return false;
  }

  const namesOf = (...names: (string | null | undefined)[]) =>
    names.map((name) => (name ? compactStr(name) : "")).filter(Boolean);
  const accNames = namesOf(
    account.name,
    account.registryData?.legalName,
    account.registryData?.tradeName,
  );
  const candNames = namesOf(candidate.name, candidate.tradeName, candidate.legalName);

  // The same name, whole: nothing above contradicts it, so it is the same company.
  if (accNames.some((name) => candNames.includes(name))) {
    return true;
  }

  // A name that only contains the other, or shares a word with it, is a guess: it counts only where the place
  // backs it (the same state, and the same city when both give one). "Acme Cargas" and "Acme Logistica" are
  // different companies until something says otherwise.
  const placeConfirmed = Boolean(accState && candState);
  const nameOverlaps = accNames.some((acc) =>
    candNames.some((cand) => cand.includes(acc) || acc.includes(cand)),
  );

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

  const accWords = new Set(
    [account.name, account.registryData?.legalName, account.registryData?.tradeName]
      .filter((name): name is string => Boolean(name))
      .flatMap(wordsOf),
  );
  const candWords = [candidate.name, candidate.tradeName, candidate.legalName]
    .filter((name): name is string => Boolean(name))
    .flatMap(wordsOf);
  const sharesWord = accWords.size > 0 && candWords.some((w) => accWords.has(w));

  if (nameOverlaps || sharesWord) {
    return placeConfirmed;
  }

  // Facts handed over about this very account, with no name of their own, are a statement by whoever gave them,
  // not a record that was found. Anything that contradicted the account (its site, its state, its city) was
  // refused above, so what is left has nothing against it.
  if (
    candidate.cnpj &&
    !account.legalIdentifier &&
    !candidate.name &&
    !candidate.tradeName &&
    !candidate.legalName
  ) {
    return true;
  }

  return false;
}

/**
 * Fills in empty fields of an account (domain, legalIdentifier/CNPJ, size, location) from enrichment data.
 * Rule: only fills EMPTY fields; never overwrites existing fields.
 * Validates CNPJ check digits before storing.
 */
export async function enrichAccount(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
  data: {
    domain?: string | null;
    cnpj?: string | null;
    size?: string | null;
    city?: string | null;
    state?: string | null;
    legalName?: string | null;
    tradeName?: string | null;
  },
): Promise<AccountRowWithRelations | null> {
  const account = await getAccountRow(prisma, spaceId, id);
  if (!account) return null;

  const currentLocation = AccountLocationSchema.safeParse(account.location).data;
  const currentRegistry = CompanyRegistrySchema.safeParse(account.registryData).data;

  const registryCnpj = data.cnpj ? normalizeCnpj(data.cnpj) : null;

  const candidateInfo = {
    cnpj: data.cnpj,
    domain: data.domain,
    city: data.city,
    state: data.state,
    legalName: data.legalName,
    tradeName: data.tradeName,
  };

  const isMatch = isConfidentCompanyMatch(
    {
      name: account.name,
      domain: account.domain,
      legalIdentifier: account.legalIdentifier,
      location: currentLocation,
      registryData: currentRegistry,
    },
    candidateInfo,
  );

  const updates: Prisma.TargetAccountUpdateInput = {};

  // 1. domain: only if empty and valid
  if (!account.domain && data.domain) {
    const cleanDomain = normalizeDomain(data.domain);
    if (cleanDomain) updates.domain = cleanDomain;
  }

  // 2. legalIdentifier (CNPJ): only if empty, valid and match is confident
  if (!account.legalIdentifier && data.cnpj && isMatch) {
    const cleanCnpj = normalizeCnpj(data.cnpj);
    if (cleanCnpj) updates.legalIdentifier = cleanCnpj;
  }

  // 3. size: only if empty and match is confident
  if (!currentRegistry?.size && data.size && data.size.trim() && (!data.cnpj || isMatch)) {
    const baseRegistry = currentRegistry ?? {
      legalName: account.name,
      status: "ATIVA",
    };
    updates.registryData = {
      ...baseRegistry,
      size: data.size.trim(),
    };
  }

  // 4. location (cidade / UF): only if empty and match is confident
  const needCity = !currentLocation?.city && Boolean(data.city?.trim());
  const needState = !currentLocation?.state && Boolean(data.state?.trim());
  if ((needCity || needState) && isMatch) {
    updates.location = {
      ...(currentLocation ?? { country: "BR", source: "enrichment" }),
      ...(needCity ? { city: data.city!.trim() } : {}),
      ...(needState ? { state: data.state!.trim().toUpperCase() } : {}),
    };
  }

  if (registryCnpj && isCnpjPlaceholderName(account.name)) {
    const info = await resolveCnpjAccountInfo(
      prisma as Partial<Pick<PrismaClient, "$queryRaw">>,
      registryCnpj,
    );
    if (info) {
      updates.name = info.name;
      if (!updates.location && (!currentLocation?.city || !currentLocation?.state)) {
        updates.location = {
          ...(currentLocation ?? { country: "BR", source: "registry" }),
          ...(!currentLocation?.city ? { city: info.location.city } : {}),
          ...(!currentLocation?.state ? { state: info.location.state } : {}),
        };
      }
    }
  }

  if (Object.keys(updates).length > 0) {
    if (typeof prisma.targetAccount.updateMany === "function") {
      await prisma.targetAccount.updateMany({
        where: { id, spaceId },
        data: updates,
      });
    } else if (
      typeof (prisma.targetAccount as unknown as { update?: (...args: unknown[]) => unknown })
        .update === "function"
    ) {
      await (prisma.targetAccount as unknown as { update: (...args: unknown[]) => unknown }).update(
        {
          where: { id },
          data: updates,
        },
      );
    }
  }

  return getAccountRow(prisma, spaceId, id);
}

/** One account of the space, archived or not, with the names of who created it. */
export async function getAccountDetailRow(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
) {
  return prisma.targetAccount.findFirst({
    where: { id, spaceId },
    include: {
      ...accountInclude,
      createdByBot: { select: { name: true } },
      createdByUser: { select: { name: true } },
      assignedUser: { select: { name: true } },
    },
  });
}

/** What a contact is loaded with: its account's name and its other phones, e-mails and profiles, in order. */
export const contactInclude = {
  account: { select: { name: true } },
  handles: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
} as const satisfies Prisma.TargetContactInclude;

export type ContactWithAccount = ContactRow & { account: { name: string }; handles?: HandleRow[] };

export function toContactDto(row: ContactWithAccount): Contact {
  return {
    id: row.id,
    accountId: row.accountId,
    accountName: row.account.name,
    name: row.name,
    role: row.role,
    email: row.email,
    phone: row.phone,
    linkedinUrl: row.linkedinUrl,
    whatsappStatus:
      row.whatsappStatus === "valid" || row.whatsappStatus === "unavailable"
        ? row.whatsappStatus
        : null,
    photo: row.photo,
    provenance: ContactProvenanceSchema.safeParse(row.provenance).data ?? null,
    committeeRole: coerceCommitteeRole(row.committeeRole),
    committeeStatus: coerceCommitteeStatus(row.committeeStatus),
    createdAt: row.createdAt.toISOString(),
    ...(row.handles
      ? {
          handles: row.handles.flatMap((handle) => {
            const kind = CONTACT_HANDLE_KINDS.find((known) => known === handle.kind);
            return kind ? [{ id: handle.id, kind, value: handle.value, label: handle.label }] : [];
          }),
        }
      : {}),
  };
}

export function toSignalDto(row: SignalRow, now: Date): Signal {
  const firedAt = row.firedAt.toISOString();
  return {
    id: row.id,
    accountId: row.accountId,
    phrase: row.phrase,
    source: row.source,
    firedAt,
    valid: isSignalValid(firedAt, now),
    typeId: row.typeId ?? null,
    evidenceUrl: row.evidenceUrl ?? null,
    snippet: row.snippet ?? null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    confidence: row.confidence ?? null,
    detector: row.detector ?? null,
  };
}

/** The signals of one account of the space, newest first. */
export async function listSignalRows(
  prisma: Pick<PrismaClient, "targetAccountSignal">,
  spaceId: string,
  accountId: string,
): Promise<SignalRow[]> {
  return prisma.targetAccountSignal.findMany({
    where: { spaceId, accountId },
    orderBy: [{ firedAt: "desc" }, { id: "desc" }],
  });
}

/** Newest first, with the contacts and signals the DTO derives from. `q` matches name and domain. */
export async function listAccountRows(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  filter: {
    q?: string | undefined;
    stage?: AccountStage | undefined;
    archived?: boolean | undefined;
    assignedUserId?: string | null | undefined;
  },
  take: number,
  cursor?: { createdAt: Date; id: string },
): Promise<AccountRowWithRelations[]> {
  const q = filter.q?.trim();
  const qDigits = q ? q.replace(/\D/g, "") : "";
  return prisma.targetAccount.findMany({
    where: {
      spaceId,
      archivedAt: filter.archived ? { not: null } : null,
      ...(filter.stage ? { stage: filter.stage } : {}),
      ...(filter.assignedUserId !== undefined ? { assignedUserId: filter.assignedUserId } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { domain: { contains: q, mode: "insensitive" } },
              ...(qDigits.length >= 4
                ? [
                    { legalIdentifier: { contains: qDigits } },
                    { name: { contains: qDigits, mode: "insensitive" as const } },
                  ]
                : []),
            ],
          }
        : {}),
      ...(cursor
        ? {
            AND: [
              {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              },
            ],
          }
        : {}),
    },
    include: accountInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

export async function getAccountRow(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
): Promise<AccountRowWithRelations | null> {
  return prisma.targetAccount.findFirst({
    where: { id, spaceId },
    include: accountInclude,
  });
}

export async function listContactRows(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  accountId: string | undefined,
  take: number,
  cursor?: { createdAt: Date; id: string },
) {
  return prisma.targetContact.findMany({
    where: {
      ...notDiscarded,
      spaceId,
      // Contacts of archived accounts leave the default list, but stay reachable through their account.
      ...(accountId ? { accountId } : { account: { archivedAt: null } }),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    include: contactInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

type Creator = {
  createdByBotId?: string | null;
  createdByUserId?: string | null;
  assignedUserId?: string | null;
};

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

/**
 * Creates the account, or returns the one the space already has for that domain. Two writers racing on
 * the same domain end with one row: the loser of the unique constraint reads the winner's.
 */
export async function createAccountWithDomain(
  prisma: Pick<PrismaClient, "targetAccount">,
  data: {
    spaceId: string;
    name: string;
    domain?: string | null | undefined;
    legalIdentifier?: string | null | undefined;
    location?: unknown;
    registryData?: unknown;
    segment?: string | null | undefined;
    fit?: Fit | null | undefined;
    stage?: AccountStage | undefined;
    assignedUserId?: string | null | undefined;
  } & Creator,
): Promise<AccountRow> {
  const domain = data.domain ?? null;
  const cnpj = data.legalIdentifier ? normalizeCnpj(data.legalIdentifier) : null;
  if (domain || cnpj) {
    const existing = await prisma.targetAccount.findFirst({
      where: {
        spaceId: data.spaceId,
        OR: [...(domain ? [{ domain }] : []), ...(cnpj ? [{ legalIdentifier: cnpj }] : [])],
      },
    });
    if (existing) return existing;
  }
  const assignedUserId =
    data.assignedUserId !== undefined ? data.assignedUserId : (data.createdByUserId ?? null);
  let resolvedName = data.name;
  let resolvedLocation = data.location;
  if (cnpj && isCnpjPlaceholderName(resolvedName)) {
    const info = await resolveCnpjAccountInfo(
      prisma as Partial<Pick<PrismaClient, "$queryRaw">>,
      cnpj,
    );
    if (info) {
      resolvedName = info.name;
      if (!resolvedLocation) resolvedLocation = info.location;
    }
  }
  try {
    return await prisma.targetAccount.create({
      data: {
        spaceId: data.spaceId,
        name: resolvedName,
        domain,
        legalIdentifier: cnpj,
        ...(resolvedLocation ? { location: resolvedLocation as Prisma.InputJsonValue } : {}),
        ...(data.registryData ? { registryData: data.registryData as Prisma.InputJsonValue } : {}),
        segment: data.segment ?? null,
        fit: data.fit ?? null,
        stage: data.stage ?? "discovery",
        createdByBotId: data.createdByBotId ?? null,
        createdByUserId: data.createdByUserId ?? null,
        assignedUserId,
      },
    });
  } catch (error) {
    if (!domain || !isUniqueViolation(error)) throw error;
    return prisma.targetAccount.findFirstOrThrow({ where: { spaceId: data.spaceId, domain } });
  }
}

const foldPerson = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** A LinkedIn profile address without the host, the query or a trailing slash, so two spellings compare equal. */
function linkedinKey(url: string | null | undefined): string {
  if (!url) return "";
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
}

/** The origins already recorded on a contact, with new ones added only for details they now fill. */
function mergedProvenance(
  current: unknown,
  added: ContactProvenance | undefined,
  filled: ReadonlyArray<keyof ContactProvenance>,
): ContactProvenance | undefined {
  const base = ContactProvenanceSchema.safeParse(current).data ?? {};
  if (!added) return Object.keys(base).length > 0 ? base : undefined;
  const next: ContactProvenance = { ...base };
  for (const key of filled) {
    const origin = added[key];
    if (origin) next[key] = origin;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Adds the person to the account, or completes the one the account already has: the same e-mail, the same LinkedIn
 * profile or the same name is the same person. A detail the person already has is never replaced, only filled in
 * when empty, so what a human typed is not overwritten by what a lookup found. `provenance` says where each detail
 * given here came from and how sure it is.
 */
export async function addContactToAccount(
  prisma: Pick<PrismaClient, "targetContact">,
  data: {
    spaceId: string;
    accountId: string;
    name: string;
    role?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
    linkedinUrl?: string | undefined;
    committeeRole?: CommitteeRole | undefined;
    /** The status to start the person in when there is no role to suggest. */
    committeeStatus?: CommitteeStatus | undefined;
    provenance?: ContactProvenance | undefined;
  } & Creator,
): Promise<ContactWithAccount> {
  const email = data.email?.trim().toLowerCase() || null;
  const include = contactInclude;
  const where = { accountId: data.accountId, spaceId: data.spaceId };

  let existing = email
    ? await prisma.targetContact.findFirst({ where: { ...where, email }, include })
    : null;
  if (!existing) {
    const key = linkedinKey(data.linkedinUrl);
    const name = foldPerson(data.name);
    const people = await prisma.targetContact.findMany({ where, include });
    existing =
      (key ? people.find((person) => linkedinKey(person.linkedinUrl) === key) : undefined) ??
      (name ? people.find((person) => foldPerson(person.name) === name) : undefined) ??
      null;
  }

  if (existing) {
    const fills: Prisma.TargetContactUpdateInput = {};
    const filled: Array<keyof ContactProvenance> = [];
    if (email && !existing.email) {
      fills.email = email;
      filled.push("email");
    }
    if (data.phone && !existing.phone) {
      fills.phone = data.phone;
      filled.push("phone");
    }
    if (data.linkedinUrl && !existing.linkedinUrl) {
      fills.linkedinUrl = data.linkedinUrl;
      fills.photoCheckedAt = null;
      filled.push("linkedinUrl");
    }
    if (data.role && !existing.role) fills.role = data.role;
    if (data.committeeRole && !existing.committeeRole) {
      fills.committeeRole = data.committeeRole;
      if (!existing.committeeStatus) fills.committeeStatus = "suggested";
    }
    if (filled.length > 0) {
      const provenance = mergedProvenance(existing.provenance, data.provenance, filled);
      if (provenance) fills.provenance = provenance;
    }
    if (Object.keys(fills).length === 0) return existing;
    try {
      return await prisma.targetContact.update({
        where: { id: existing.id },
        data: fills,
        include,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Another contact holds that e-mail: keep the person as they were.
      return existing;
    }
  }

  const provenance = mergedProvenance(
    null,
    data.provenance,
    (["email", "phone", "linkedinUrl"] as const).filter((key) =>
      key === "email" ? Boolean(email) : Boolean(data[key]),
    ),
  );
  try {
    return await prisma.targetContact.create({
      data: {
        spaceId: data.spaceId,
        accountId: data.accountId,
        name: data.name,
        role: data.role ?? null,
        email,
        phone: data.phone ?? null,
        linkedinUrl: data.linkedinUrl ?? null,
        committeeRole: data.committeeRole ?? null,
        committeeStatus: data.committeeRole ? "suggested" : (data.committeeStatus ?? null),
        ...(provenance ? { provenance } : {}),
        createdByBotId: data.createdByBotId ?? null,
        createdByUserId: data.createdByUserId ?? null,
      },
      include,
    });
  } catch (error) {
    if (!email || !isUniqueViolation(error)) throw error;
    return prisma.targetContact.findFirstOrThrow({ where: { ...where, email }, include });
  }
}

export type AccountOpResult<T> = { ok: true; value: T } | { ok: false; error: string };

const NOT_FOUND = "Account not found.";

/**
 * Create an account from validated input; matching domain, CNPJ, or normalized name finds and updates
 * the existing account (empty fields only), avoiding duplicates.
 */
export async function createAccount(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  input: CreateAccountInput,
  creator: Creator,
): Promise<AccountOpResult<AccountRowWithRelations>> {
  let domain: string | null = null;
  if (input.domain) {
    domain = normalizeDomain(input.domain);
    if (!domain) return { ok: false, error: "domain must look like acme.com." };
  }
  let cnpj: string | null = null;
  if (input.cnpj) {
    cnpj = normalizeCnpj(input.cnpj);
    if (!cnpj) return { ok: false, error: "Enter a valid CNPJ." };
  }

  let resolvedName = input.name;
  if (cnpj && isCnpjPlaceholderName(resolvedName)) {
    const info = await resolveCnpjAccountInfo(
      prisma as Partial<Pick<PrismaClient, "$queryRaw">>,
      cnpj,
    );
    if (info) resolvedName = info.name;
  }
  const nameNorm = normalizeCompanyName(resolvedName);

  // 1. Search for existing account by domain, CNPJ, or name
  const orConditions: Prisma.TargetAccountWhereInput[] = [];
  if (domain) orConditions.push({ domain });
  if (cnpj) orConditions.push({ legalIdentifier: cnpj });
  orConditions.push({ name: { equals: resolvedName.trim(), mode: "insensitive" } });

  const existingByKeys = await prisma.targetAccount.findFirst({
    where: {
      spaceId,
      archivedAt: null,
      OR: orConditions,
    },
    include: accountInclude,
  });

  let existing = existingByKeys;
  if (!existing && nameNorm && typeof prisma.targetAccount.findMany === "function") {
    const allInSpace = await prisma.targetAccount.findMany({
      where: { spaceId, archivedAt: null },
      include: accountInclude,
    });
    existing =
      allInSpace.find((row) => {
        const cNorm = normalizeCompanyName(row.name);
        if (!cNorm) return false;
        if (cNorm === nameNorm) return true;
        if (cNorm.length >= 3 && nameNorm.length >= 3) {
          return cNorm.includes(nameNorm) || nameNorm.includes(cNorm);
        }
        return false;
      }) ?? null;
  }

  if (existing) {
    await enrichAccount(prisma, spaceId, existing.id, {
      domain,
      cnpj,
    });
    if (
      !existing.segment &&
      input.segment &&
      typeof prisma.targetAccount.updateMany === "function"
    ) {
      await prisma.targetAccount.updateMany({
        where: { id: existing.id, spaceId },
        data: { segment: input.segment },
      });
    }
    if (!existing.fit && input.fit && typeof prisma.targetAccount.updateMany === "function") {
      await prisma.targetAccount.updateMany({
        where: { id: existing.id, spaceId },
        data: { fit: input.fit },
      });
    }
    const full = await getAccountRow(prisma, spaceId, existing.id);
    return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
  }

  const assignedUserId =
    input.assignedUserId !== undefined ? input.assignedUserId : (creator.createdByUserId ?? null);
  let createdRow: AccountRow;
  try {
    createdRow = await prisma.targetAccount.create({
      data: {
        spaceId,
        name: resolvedName,
        domain,
        segment: input.segment ?? null,
        fit: input.fit ?? null,
        stage: input.stage ?? "discovery",
        createdByBotId: creator.createdByBotId ?? null,
        createdByUserId: creator.createdByUserId ?? null,
        assignedUserId,
        ...(cnpj ? { legalIdentifier: cnpj } : {}),
      },
    });
  } catch (error) {
    if (!domain || !isUniqueViolation(error)) throw error;
    createdRow = await prisma.targetAccount.findFirstOrThrow({ where: { spaceId, domain } });
  }

  const full = await getAccountRow(prisma, spaceId, createdRow.id);
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

/** Transfers the account to another member in the space. Allowed by current owner or space admin/owner. */
export async function transferAccount(
  prisma: Pick<PrismaClient, "targetAccount" | "spaceMember">,
  spaceId: string,
  input: { id: string; assignedUserId: string },
  actorUserId: string,
): Promise<AccountOpResult<AccountRowWithRelations>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.id, spaceId },
    select: { id: true, assignedUserId: true, createdByUserId: true },
  });
  if (!account) return { ok: false, error: NOT_FOUND };

  // Target user must belong to this space
  const targetMember = await prisma.spaceMember.findFirst({
    where: { spaceId, userId: input.assignedUserId },
    select: { id: true },
  });
  if (!targetMember) return { ok: false, error: "Target user is not a member of this workspace." };

  const currentOwner = account.assignedUserId || account.createdByUserId;
  const isDirectOwner = currentOwner === actorUserId;
  if (!isDirectOwner) {
    const actorMember = await prisma.spaceMember.findFirst({
      where: { spaceId, userId: actorUserId },
      select: { role: true, member: { select: { role: true } } },
    });
    const roles = [
      ...(actorMember?.role ? actorMember.role.split(",") : []),
      ...(actorMember?.member?.role ? actorMember.member.role.split(",") : []),
    ];
    const canManage = roles.includes("owner") || roles.includes("admin");
    if (!canManage) {
      return {
        ok: false,
        error: "Apenas o responsável atual ou um administrador pode transferir a conta.",
      };
    }
  }

  await prisma.targetAccount.updateMany({
    where: { id: input.id, spaceId },
    data: { assignedUserId: input.assignedUserId },
  });

  const full = await getAccountRow(prisma, spaceId, input.id);
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

export async function updateAccount(
  prisma: Pick<PrismaClient, "targetAccount"> & Partial<Pick<PrismaClient, "funnelEvent">>,
  spaceId: string,
  input: UpdateAccountInput & {
    stage?: AccountStage | undefined;
    size?: string | null | undefined;
    city?: string | null | undefined;
    state?: string | null | undefined;
  },
): Promise<AccountOpResult<AccountRowWithRelations>> {
  const trackStageEvent =
    input.stage !== undefined && typeof prisma.funnelEvent?.create === "function";
  let beforeStage: AccountStage | null = null;
  if (trackStageEvent) {
    const prev = await prisma.targetAccount.findFirst({
      where: { id: input.id, spaceId },
      select: { stage: true },
    });
    if (prev) beforeStage = coerceStage(prev.stage);
  }
  const data: Prisma.TargetAccountUpdateInput = {};
  if (input.name !== undefined) {
    data.name = input.name;
    // Another name is another way to find the company in the Receita base.
    data.receitaCheckedAt = null;
  }
  if (input.segment !== undefined) data.segment = input.segment || null;
  if (input.fit !== undefined) data.fit = input.fit;
  if (input.stage !== undefined) data.stage = input.stage;
  if (input.domain !== undefined) {
    // Removing the site is asking for none; text that is no site is refused, never taken as a removal.
    const domain = input.domain ? normalizeDomain(input.domain) : null;
    if (input.domain && !domain) return { ok: false, error: "The site must look like acme.com." };
    if (domain) {
      const other = await prisma.targetAccount.findFirst({
        where: { spaceId, domain, NOT: { id: input.id } },
        select: { name: true },
      });
      if (other) return { ok: false, error: `${other.name} already has that site.` };
    }
    data.domain = domain;
    // A new site is something new to look for in the CRM and in the Receita base.
    data.crmCheckedAt = null;
    data.receitaCheckedAt = null;
  }
  if (input.cnpj !== undefined) {
    data.legalIdentifier = input.cnpj ? normalizeCnpj(input.cnpj) : null;
    data.crmCheckedAt = null;
  }
  if (input.links) {
    // A profile of that network, or none: text that is another network's address is refused, never kept.
    const kept = storedAccountLinks((await getAccountRow(prisma, spaceId, input.id))?.socialLinks);
    for (const network of ACCOUNT_LINK_NETWORKS) {
      const written = input.links[network];
      if (written === undefined) continue;
      if (!written) {
        kept[network] = null;
        continue;
      }
      const address = normalizeAccountLink(network, written);
      if (!address)
        return { ok: false, error: `That is not an address of ${LINK_NETWORK_NAMES[network]}.` };
      kept[network] = address;
    }
    data.socialLinks = kept;
  }

  if (input.size !== undefined || input.city !== undefined || input.state !== undefined) {
    const existing = await getAccountRow(prisma, spaceId, input.id);
    if (existing) {
      if (input.size !== undefined && input.size) {
        const reg = CompanyRegistrySchema.safeParse(existing.registryData).data ?? {
          legalName: existing.name,
          status: "ATIVA",
        };
        data.registryData = { ...reg, size: input.size.trim() };
      }
      if (input.city !== undefined || input.state !== undefined) {
        const loc = AccountLocationSchema.safeParse(existing.location).data ?? {
          country: "BR",
          source: "manual",
        };
        data.location = {
          ...loc,
          ...(input.city !== undefined ? { city: input.city || undefined } : {}),
          ...(input.state !== undefined ? { state: input.state?.toUpperCase() || undefined } : {}),
        };
      }
    }
  }

  let count: number;
  try {
    ({ count } = await prisma.targetAccount.updateMany({
      where: { id: input.id, spaceId },
      data,
    }));
  } catch (error) {
    // Another writer took the same site between the check and the save.
    if (!isUniqueViolation(error)) throw error;
    return { ok: false, error: "Another account already has that site." };
  }
  if (count === 0) return { ok: false, error: NOT_FOUND };
  const full = await getAccountRow(prisma, spaceId, input.id);
  if (full && input.stage !== undefined && beforeStage !== null && beforeStage !== input.stage) {
    await emitFunnelEvent(prisma, {
      spaceId,
      accountId: input.id,
      eventType: "account_stage_changed",
      factId: `${input.id}:${beforeStage}->${input.stage}:${full.updatedAt.toISOString()}`,
      payload: { fromStage: beforeStage, toStage: input.stage },
      occurredAt: full.updatedAt.toISOString(),
    });
  }
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

/**
 * Marks the account won, or takes that back. It is a mark on the same account, apart from the stage, so a won account
 * can also be In CRM. The first win keeps its date: winning again changes nothing.
 */
export async function setAccountWon(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  id: string,
  won: boolean,
  now: Date = new Date(),
): Promise<AccountOpResult<AccountRowWithRelations>> {
  const before = await prisma.targetAccount.findFirst({
    where: { id, spaceId },
    select: { wonAt: true },
  });
  if (!before) return { ok: false, error: NOT_FOUND };
  if (won && !before.wonAt) {
    await prisma.targetAccount.updateMany({
      where: { id, spaceId, wonAt: null },
      data: { wonAt: now },
    });
  } else if (!won && before.wonAt) {
    await prisma.targetAccount.updateMany({ where: { id, spaceId }, data: { wonAt: null } });
  }
  const full = await getAccountRow(prisma, spaceId, id);
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

/** Updates or clears an account's scheduled next step timestamp and note. */
export async function setAccountNextStep(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  input: {
    id: string;
    nextStepAt?: Date | null | undefined;
    nextStepNote?: string | null | undefined;
  },
): Promise<AccountOpResult<AccountRowWithRelations>> {
  const before = await getAccountRow(prisma, spaceId, input.id);
  if (!before) return { ok: false, error: NOT_FOUND };
  const data: Prisma.TargetAccountUpdateManyMutationInput = {};
  if (input.nextStepAt !== undefined) data.nextStepAt = input.nextStepAt;
  if (input.nextStepNote !== undefined) {
    data.nextStepNote = input.nextStepNote?.trim() ? input.nextStepNote.trim() : null;
  }
  if (Object.keys(data).length > 0) {
    await prisma.targetAccount.updateMany({ where: { id: input.id, spaceId }, data });
  }
  const full = await getAccountRow(prisma, spaceId, input.id);
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

/** The won companies of the space, newest win first, with the traits their records have. Archived ones do not count. */
export async function listWonCompanies(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
): Promise<WonCompany[]> {
  const rows = await prisma.targetAccount.findMany({
    where: { spaceId, wonAt: { not: null }, archivedAt: null },
    select: { name: true, segment: true, registryData: true, location: true },
    orderBy: [{ wonAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => {
    const registry = CompanyRegistrySchema.safeParse(row.registryData).data;
    const location = AccountLocationSchema.safeParse(row.location).data;
    return {
      name: row.name,
      sector: row.segment ?? registry?.mainActivity ?? null,
      size: registry?.size ?? null,
      city: location?.city ?? null,
      state: location?.state ?? null,
    };
  });
}

/** Archives or restores an account of the space. Nothing is deleted: the stage and the history stay. */
export async function setAccountArchived(
  prisma: Pick<PrismaClient, "targetAccount" | "targetSequence">,
  spaceId: string,
  id: string,
  archived: boolean,
): Promise<AccountOpResult<AccountRowWithRelations>> {
  const { count } = await prisma.targetAccount.updateMany({
    where: { id, spaceId },
    data: { archivedAt: archived ? new Date() : null },
  });
  if (count === 0) return { ok: false, error: NOT_FOUND };
  // Nothing goes out for an archived account; restoring does not resume what it paused.
  if (archived) {
    await prisma.targetSequence.updateMany({
      where: { accountId: id, spaceId, status: "active" },
      data: { status: "paused", pauseReason: "account_archived" },
    });
  }
  const full = await getAccountRow(prisma, spaceId, id);
  return full ? { ok: true, value: full } : { ok: false, error: NOT_FOUND };
}

export async function createContact(
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">,
  spaceId: string,
  input: CreateContactInput,
  creator: Creator,
): Promise<AccountOpResult<ContactWithAccount>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true },
  });
  if (!account) return { ok: false, error: NOT_FOUND };
  const row = await addContactToAccount(prisma, { ...input, spaceId, ...creator });
  return { ok: true, value: row };
}

/** Changes the contact's name, role, e-mail, phone or LinkedIn; an empty value clears it. */
export async function updateContact(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  input: UpdateContactInput,
): Promise<AccountOpResult<ContactWithAccount>> {
  const data: {
    name?: string;
    role?: string | null;
    email?: string | null;
    phone?: string | null;
    linkedinUrl?: string | null;
    photo?: string | null;
    photoCheckedAt?: Date | null;
  } = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.role !== undefined) data.role = input.role || null;
  if (input.email !== undefined) data.email = input.email.toLowerCase() || null;
  if (input.phone !== undefined) data.phone = input.phone || null;
  if (input.linkedinUrl !== undefined) {
    data.linkedinUrl = input.linkedinUrl || null;
    data.photo = null;
    data.photoCheckedAt = null;
  }
  try {
    // A new number has not been asked about yet; the same number keeps what is known of it.
    if (input.phone !== undefined) {
      await prisma.targetContact.updateMany({
        where: {
          id: input.id,
          spaceId,
          whatsappStatus: { not: null },
          OR: [{ phone: null }, { phone: { not: input.phone || "" } }],
        },
        data: { whatsappStatus: null, whatsappCheckedAt: null },
      });
    }
    const { count } = await prisma.targetContact.updateMany({
      where: { id: input.id, spaceId },
      data,
    });
    if (count === 0) return { ok: false, error: "Contact not found." };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: "Another contact of this account has that e-mail." };
    }
    throw error;
  }
  const row = await prisma.targetContact.findFirst({
    where: { id: input.id, spaceId },
    include: contactInclude,
  });
  return row ? { ok: true, value: row } : { ok: false, error: "Contact not found." };
}

/**
 * Removes the contacts, for good. What they did stays on the account: their interactions lose the link to the person,
 * and a sequence step that was still waiting for one of them is skipped, so nothing is sent to a contact that is gone.
 */
export async function deleteContacts(
  prisma: Pick<PrismaClient, "targetContact" | "targetSequenceStep" | "$transaction">,
  spaceId: string,
  ids: string[],
): Promise<{ deleted: number }> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.targetContact.findMany({
      where: { spaceId, id: { in: ids } },
      select: { id: true },
    });
    const own = found.map((row) => row.id);
    if (own.length === 0) return { deleted: 0 };
    await tx.targetSequenceStep.updateMany({
      where: { spaceId, contactId: { in: own }, status: "pending" },
      data: { status: "skipped" },
    });
    const { count } = await tx.targetContact.deleteMany({ where: { spaceId, id: { in: own } } });
    return { deleted: count };
  });
}

/** Accepting or discarding is for a suggestion only; a decision already taken is not reopened here. */
export async function decideContact(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  input: DecideContactInput,
): Promise<AccountOpResult<ContactWithAccount>> {
  const { count } = await prisma.targetContact.updateMany({
    where: { id: input.id, spaceId, committeeStatus: "suggested" },
    data: { committeeStatus: input.status },
  });
  if (count === 0) return { ok: false, error: "Suggested contact not found." };
  const row = await prisma.targetContact.findFirst({
    where: { id: input.id, spaceId },
    include: contactInclude,
  });
  return row ? { ok: true, value: row } : { ok: false, error: "Suggested contact not found." };
}

/**
 * Records a signal with its evidence. A signal whose dedupe key the account already has is that signal, handed back
 * as `duplicate` instead of recorded twice, so a collector that finds the same article again changes nothing.
 */
export async function createSignal(
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal"> &
    Partial<Pick<PrismaClient, "funnelEvent">>,
  spaceId: string,
  input: AddSignalInput,
  creator: Creator,
  extra: { detector?: string | null; costCredits?: number | null; payload?: unknown } = {},
): Promise<AccountOpResult<SignalRow> & { duplicate?: boolean }> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true },
  });
  if (!account) return { ok: false, error: NOT_FOUND };

  // CNPJ and registry queries are cadastral facts, not buying signals: do not store as signals
  if (isRegistrySignal(input)) {
    const cnpjMatch = input.phrase.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{14}/);
    const cnpj = cnpjMatch ? normalizeCnpj(cnpjMatch[0]) : null;
    if (cnpj) {
      await enrichAccount(prisma, spaceId, input.accountId, { cnpj });
    }
    const existing = await prisma.targetAccountSignal.findFirst({
      where: { accountId: input.accountId, spaceId },
    });
    if (existing) return { ok: true, value: existing, duplicate: true };
    return {
      ok: true,
      value: {
        id: "sig_registry",
        spaceId,
        accountId: input.accountId,
        phrase: input.phrase,
        source: input.source ?? null,
        firedAt: new Date(),
        typeId: input.typeId ?? "registry",
        evidenceUrl: input.evidenceUrl ?? null,
        snippet: input.snippet ?? null,
        publishedAt: null,
        confidence: null,
        detector: extra.detector ?? null,
        costCredits: null,
        payload: null,
        dedupeKey: null,
        createdAt: new Date(),
      } as SignalRow,
      duplicate: true,
    };
  }

  if (input.dedupeKey) {
    const existing = await prisma.targetAccountSignal.findFirst({
      where: { accountId: input.accountId, dedupeKey: input.dedupeKey },
    });
    if (existing) return { ok: true, value: existing, duplicate: true };
  }
  const data = {
    spaceId,
    accountId: input.accountId,
    phrase: input.phrase,
    source: input.source || null,
    firedAt: input.firedAt ? new Date(input.firedAt) : new Date(),
    createdByBotId: creator.createdByBotId ?? null,
    createdByUserId: creator.createdByUserId ?? null,
    typeId: input.typeId ?? null,
    evidenceUrl: input.evidenceUrl ?? null,
    snippet: input.snippet ?? null,
    publishedAt: input.publishedAt ? new Date(input.publishedAt) : null,
    confidence: input.confidence ?? null,
    dedupeKey: input.dedupeKey ?? null,
    detector: extra.detector ?? null,
    costCredits: extra.costCredits ?? null,
    ...(extra.payload !== undefined ? { payload: extra.payload as object } : {}),
  };
  try {
    const created = await prisma.targetAccountSignal.create({ data });
    await emitFunnelEvent(prisma, {
      spaceId,
      accountId: input.accountId,
      eventType: "signal_added",
      factId: created.id,
      payload: {
        signalId: created.id,
        typeId: data.typeId,
        phrase: data.phrase,
        source: data.source,
        detector: data.detector,
      },
      occurredAt: data.firedAt.toISOString(),
    });
    return { ok: true, value: created };
  } catch (error) {
    // Two runs found the same item at once: the other one recorded it.
    if ((error as { code?: string } | null)?.code === "P2002" && input.dedupeKey) {
      const existing = await prisma.targetAccountSignal.findFirst({
        where: { accountId: input.accountId, dedupeKey: input.dedupeKey },
      });
      if (existing) return { ok: true, value: existing, duplicate: true };
    }
    throw error;
  }
}

/** The dedupe keys of these the account already has, so a collector hands the bot only what is new. */
export async function knownSignalKeys(
  prisma: Pick<PrismaClient, "targetAccountSignal">,
  accountId: string,
  keys: string[],
): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await prisma.targetAccountSignal.findMany({
    where: { accountId, dedupeKey: { in: keys } },
    select: { dedupeKey: true },
  });
  return new Set(rows.flatMap((row) => (row.dedupeKey ? [row.dedupeKey] : [])));
}

/**
 * Deletes a single signal strictly inside `spaceId`, returning its `accountId` so the caller can
 * notify listeners to recompute the account's signal score immediately.
 */
export async function deleteSignal(
  prisma: Pick<PrismaClient, "targetAccountSignal">,
  spaceId: string,
  signalId: string,
): Promise<AccountOpResult<{ id: string; accountId: string }>> {
  const existing = await prisma.targetAccountSignal.findFirst({
    where: { id: signalId, spaceId },
    select: { id: true, accountId: true },
  });
  if (!existing) return { ok: false, error: NOT_FOUND };
  await prisma.targetAccountSignal.deleteMany({
    where: { id: signalId, spaceId },
  });
  return { ok: true, value: existing };
}

const PHOTO_RETRY_MS = 24 * 60 * 60 * 1000;

/**
 * Takes the right to look a contact's photo up, in one statement so that only one instance does it, and
 * returns the profile to look up. A miss is not asked again for a day. Null when it is not this caller's turn.
 */
export async function claimContactPhotoLookup(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  contactId: string,
  now: Date,
): Promise<string | null> {
  const { count } = await prisma.targetContact.updateMany({
    where: {
      id: contactId,
      spaceId,
      photo: null,
      linkedinUrl: { not: null },
      OR: [
        { photoCheckedAt: null },
        { photoCheckedAt: { lt: new Date(now.getTime() - PHOTO_RETRY_MS) } },
      ],
    },
    data: { photoCheckedAt: now },
  });
  if (count === 0) return null;
  const row = await prisma.targetContact.findFirst({
    where: { id: contactId, spaceId },
    select: { linkedinUrl: true },
  });
  return row?.linkedinUrl ?? null;
}

export async function setContactPhoto(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  contactId: string,
  photo: string,
): Promise<void> {
  await prisma.targetContact.updateMany({ where: { id: contactId, spaceId }, data: { photo } });
}
