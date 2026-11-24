import type { AccountCrmLink, AccountNote, AccountStage, CrmMatchKind } from "@althius/contracts";
import {
  ACCOUNT_STAGES,
  CRM_STAGE,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeDomain,
} from "@althius/contracts";
import type {
  AccountCrmLink as LinkRow,
  AccountNote as NoteRow,
  PrismaClient,
  TargetAccount,
} from "./client.js";
import { emitFunnelEvent } from "./funnel-events.js";

/** A company of a CRM, as far as telling it from the account goes. */
export interface CrmCandidate {
  externalId: string;
  name: string;
  website: string | null;
  cnpj: string | null;
}

/** What is known of an account that a CRM company can be told by. */
export type CrmMatchTarget = Pick<TargetAccount, "name" | "domain" | "legalIdentifier">;

export type CrmMatch<T extends CrmCandidate = CrmCandidate> =
  | { sure: true; kind: "cnpj" | "domain"; company: T }
  | { sure: false; kind: "name"; company: T };

const labelOf = (provider: string) =>
  ({ hubspot: "HubSpot", pipedrive: "Pipedrive", salesforce: "Salesforce" })[provider] ?? provider;

/** One company out of several that fit, or none when two fit as well: a guess between them would tie the wrong one. */
function only<T extends CrmCandidate>(found: T[]): T | null {
  const ids = new Set(found.map((company) => company.externalId));
  return ids.size === 1 ? (found[0] ?? null) : null;
}

/**
 * Which company of a CRM is the account. The CNPJ is the surest, then the site; the name alone only suggests, since
 * two companies may share one. Two companies that fit equally are no match at all.
 */
export function matchCrmCompany<T extends CrmCandidate>(
  account: CrmMatchTarget,
  companies: readonly T[],
): CrmMatch<T> | null {
  const cnpj = account.legalIdentifier ? normalizeCnpj(account.legalIdentifier) : null;
  if (cnpj) {
    const company = only(
      companies.filter((entry) => entry.cnpj && normalizeCnpj(entry.cnpj) === cnpj),
    );
    if (company) return { sure: true, kind: "cnpj", company };
  }
  const domain = account.domain ? normalizeDomain(account.domain) : null;
  if (domain) {
    const company = only(
      companies.filter((entry) => entry.website && normalizeDomain(entry.website) === domain),
    );
    if (company) return { sure: true, kind: "domain", company };
  }
  const name = normalizeCompanyName(account.name);
  if (name.length >= 3) {
    const company = only(companies.filter((entry) => normalizeCompanyName(entry.name) === name));
    if (company) return { sure: false, kind: "name", company };
  }
  return null;
}

export interface CrmLinkInput {
  provider: string;
  externalId: string;
  externalName?: string | null;
  externalUrl?: string | null;
  matchedBy: CrmMatchKind;
}

type LinkDb = Pick<PrismaClient, "targetAccount" | "accountCrmLink">;
type LinkResult = { ok: true; link: LinkRow } | { ok: false; error: string };

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

/**
 * Ties the account to its company in a CRM, and puts it In CRM, remembering the stage it was in. Tying again only
 * refreshes the tie. A CRM company belongs to one account of the workspace: one already tied to another is refused.
 */
export async function linkAccountToCrm(
  prisma: LinkDb,
  spaceId: string,
  accountId: string,
  input: CrmLinkInput,
  now: Date = new Date(),
): Promise<LinkResult> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: accountId, spaceId },
    select: { id: true, stage: true, crmName: true, crmUrl: true, sentToCrmAt: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  const taken = await prisma.accountCrmLink.findFirst({
    where: {
      spaceId,
      provider: input.provider,
      externalId: input.externalId,
      NOT: { accountId },
    },
    select: { id: true },
  });
  if (taken) return { ok: false, error: "That company is already tied to another account." };
  const before = await prisma.accountCrmLink.findUnique({
    where: { accountId_provider: { accountId, provider: input.provider } },
  });
  const stageBefore =
    before && before.status === "active" && before.stageBeforeCrm
      ? before.stageBeforeCrm
      : account.stage === CRM_STAGE
        ? (before?.stageBeforeCrm ?? null)
        : account.stage;
  const fields = {
    externalId: input.externalId,
    externalName: input.externalName ?? null,
    externalUrl: input.externalUrl ?? null,
    matchedBy: input.matchedBy,
    status: "active",
    stageBeforeCrm: stageBefore,
    lastSeenAt: now,
    missingChecks: 0,
  };
  let link: LinkRow;
  try {
    link = await prisma.accountCrmLink.upsert({
      where: { accountId_provider: { accountId, provider: input.provider } },
      create: { spaceId, accountId, provider: input.provider, ...fields },
      update: fields,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return { ok: false, error: "That company is already tied to another account." };
  }
  await prisma.targetAccount.updateMany({
    where: { id: accountId, spaceId },
    data: {
      stage: CRM_STAGE,
      crmName: labelOf(input.provider),
      crmUrl: input.externalUrl ?? account.crmUrl,
      sentToCrmAt: account.sentToCrmAt ?? now,
      crmCheckedAt: now,
    },
  });
  if (account.stage !== CRM_STAGE) {
    const fromStage: AccountStage = (ACCOUNT_STAGES as readonly string[]).includes(account.stage)
      ? (account.stage as AccountStage)
      : "discovery";
    await emitFunnelEvent(prisma as Partial<Pick<PrismaClient, "funnelEvent">>, {
      spaceId,
      accountId,
      eventType: "account_stage_changed",
      factId: `${accountId}:${fromStage}->${CRM_STAGE}:${now.toISOString()}`,
      payload: { fromStage, toStage: CRM_STAGE },
      occurredAt: now.toISOString(),
    });
  }
  return { ok: true, link };
}

/** The CRM confirmed the record is still there. */
export async function noteCrmLinkSeen(
  prisma: Pick<PrismaClient, "accountCrmLink">,
  link: Pick<LinkRow, "id">,
  now: Date,
  name?: string | null,
) {
  await prisma.accountCrmLink.update({
    where: { id: link.id },
    data: { lastSeenAt: now, missingChecks: 0, ...(name ? { externalName: name } : {}) },
  });
}

/** How many checks in a row must not find the record before the company is taken to have left the CRM. */
export const CRM_MISSING_CHECKS = 2;

/**
 * The CRM did not have the record this time. The second time in a row the tie is gone, and an account that is In CRM
 * only because of it goes back to the stage it came from.
 */
export async function noteCrmLinkMissing(
  prisma: LinkDb,
  link: Pick<LinkRow, "id" | "accountId" | "spaceId" | "missingChecks" | "stageBeforeCrm">,
): Promise<{ gone: boolean }> {
  const missing = link.missingChecks + 1;
  if (missing < CRM_MISSING_CHECKS) {
    await prisma.accountCrmLink.update({
      where: { id: link.id },
      data: { missingChecks: missing },
    });
    return { gone: false };
  }
  await prisma.accountCrmLink.update({
    where: { id: link.id },
    data: { missingChecks: missing, status: "gone" },
  });
  const another = await prisma.accountCrmLink.findFirst({
    where: { accountId: link.accountId, status: "active" },
    select: { id: true },
  });
  if (!another) {
    const nextStage: AccountStage =
      link.stageBeforeCrm && (ACCOUNT_STAGES as readonly string[]).includes(link.stageBeforeCrm)
        ? (link.stageBeforeCrm as AccountStage)
        : "discovery";
    const { count } = await prisma.targetAccount.updateMany({
      where: { id: link.accountId, spaceId: link.spaceId, stage: CRM_STAGE },
      data: { stage: nextStage, crmName: null, crmUrl: null },
    });
    if (count > 0) {
      const now = new Date();
      await emitFunnelEvent(prisma as Partial<Pick<PrismaClient, "funnelEvent">>, {
        spaceId: link.spaceId,
        accountId: link.accountId,
        eventType: "account_stage_changed",
        factId: `${link.accountId}:${CRM_STAGE}->${nextStage}:${now.toISOString()}`,
        payload: { fromStage: CRM_STAGE, toStage: nextStage },
        occurredAt: now.toISOString(),
      });
    }
  }
  return { gone: true };
}

/** The accounts of the space whose CRM was not asked since `before`, or never, and that have something to be told by. */
export async function accountsToCheckInCrm(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  before: Date,
  limit: number,
) {
  return prisma.targetAccount.findMany({
    where: {
      spaceId,
      archivedAt: null,
      stage: { not: CRM_STAGE },
      OR: [{ crmCheckedAt: null }, { crmCheckedAt: { lt: before } }],
    },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
    orderBy: [{ crmCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: limit,
  });
}

/** The tie of an account that is in effect, for its page. */
export async function activeCrmLink(
  prisma: Pick<PrismaClient, "accountCrmLink">,
  spaceId: string,
  accountId: string,
): Promise<LinkRow | null> {
  return prisma.accountCrmLink.findFirst({
    where: { spaceId, accountId, status: "active" },
    orderBy: { updatedAt: "desc" },
  });
}

export function toCrmLinkDto(row: LinkRow): AccountCrmLink {
  return {
    provider: row.provider,
    label: labelOf(row.provider),
    matchedBy: row.matchedBy as CrmMatchKind,
    status: row.status === "gone" ? "gone" : "active",
    url: row.externalUrl ?? null,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
  };
}

/** Marks the account as asked, so it is not asked again until its site or CNPJ changes or the interval passes. */
export async function markCrmChecked(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  accountId: string,
  now: Date,
) {
  await prisma.targetAccount.updateMany({
    where: { id: accountId, spaceId },
    data: { crmCheckedAt: now },
  });
}

// ---- Notes -------------------------------------------------------------------------------------------------------

/** Most notes one account page loads, newest first. */
export const ACCOUNT_NOTE_LIST_LIMIT = 200;

type NoteDb = Pick<PrismaClient, "accountNote" | "targetAccount">;

export interface NoteReader {
  userId: string;
  /** May change what others wrote: an owner or admin of the workspace. */
  admin: boolean;
}

export function toAccountNoteDto(row: NoteRow, reader: NoteReader): AccountNote {
  return {
    id: row.id,
    accountId: row.accountId,
    body: row.body,
    source: row.source === "crm" ? "crm" : "manual",
    crmLabel: row.source === "crm" && row.provider ? labelOf(row.provider) : null,
    authorName: row.authorName ?? null,
    occurredAt: row.occurredAt.toISOString(),
    editable: row.source === "manual" && (row.authorUserId === reader.userId || reader.admin),
  };
}

export async function listAccountNotes(
  prisma: Pick<PrismaClient, "accountNote">,
  spaceId: string,
  accountId: string,
): Promise<NoteRow[]> {
  return prisma.accountNote.findMany({
    where: { spaceId, accountId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: ACCOUNT_NOTE_LIST_LIMIT,
  });
}

type NoteResult = { ok: true; value: NoteRow } | { ok: false; error: string };

/** A note by hand, kept with the name of whoever wrote it as it was then. */
export async function createAccountNote(
  prisma: NoteDb,
  spaceId: string,
  input: { accountId: string; body: string },
  author: { userId: string; name: string },
  now: Date = new Date(),
): Promise<NoteResult> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  const value = await prisma.accountNote.create({
    data: {
      spaceId,
      accountId: input.accountId,
      body: input.body,
      source: "manual",
      authorUserId: author.userId,
      authorName: author.name,
      occurredAt: now,
    },
  });
  return { ok: true, value };
}

/** Only a note written by hand changes, and only its author or an admin changes it: the CRM's own are its. */
async function ownNote(
  prisma: Pick<PrismaClient, "accountNote">,
  spaceId: string,
  id: string,
  reader: NoteReader,
): Promise<NoteResult> {
  const row = await prisma.accountNote.findFirst({ where: { id, spaceId } });
  if (!row) return { ok: false, error: "Note not found." };
  if (row.source !== "manual")
    return { ok: false, error: "A note from the CRM can't be changed here." };
  if (row.authorUserId !== reader.userId && !reader.admin) {
    return { ok: false, error: "Only the author can change this note." };
  }
  return { ok: true, value: row };
}

export async function updateAccountNote(
  prisma: Pick<PrismaClient, "accountNote">,
  spaceId: string,
  input: { id: string; body: string },
  reader: NoteReader,
): Promise<NoteResult> {
  const own = await ownNote(prisma, spaceId, input.id, reader);
  if (!own.ok) return own;
  const value = await prisma.accountNote.update({
    where: { id: input.id },
    data: { body: input.body },
  });
  return { ok: true, value };
}

export async function deleteAccountNote(
  prisma: Pick<PrismaClient, "accountNote">,
  spaceId: string,
  id: string,
  reader: NoteReader,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const own = await ownNote(prisma, spaceId, id, reader);
  if (!own.ok) return own;
  await prisma.accountNote.delete({ where: { id } });
  return { ok: true };
}

export interface CrmNoteInput {
  externalId: string;
  body: string;
  authorName: string | null;
  occurredAt: Date;
}

/**
 * Keeps what a CRM holds about the company: each note is written or refreshed by its id there. When every page was
 * read, a note the CRM no longer has is dropped too; when only some were, nothing is.
 */
export async function replaceCrmNotes(
  prisma: Pick<PrismaClient, "accountNote" | "accountCrmLink">,
  spaceId: string,
  link: Pick<LinkRow, "id" | "accountId" | "provider">,
  notes: readonly CrmNoteInput[],
  complete: boolean,
  now: Date = new Date(),
) {
  for (const note of notes) {
    const fields = {
      body: note.body,
      authorName: note.authorName,
      occurredAt: note.occurredAt,
    };
    await prisma.accountNote.upsert({
      where: {
        accountId_provider_externalId: {
          accountId: link.accountId,
          provider: link.provider,
          externalId: note.externalId,
        },
      },
      create: {
        spaceId,
        accountId: link.accountId,
        provider: link.provider,
        externalId: note.externalId,
        source: "crm",
        ...fields,
      },
      update: fields,
    });
  }
  if (complete) {
    await prisma.accountNote.deleteMany({
      where: {
        spaceId,
        accountId: link.accountId,
        source: "crm",
        provider: link.provider,
        externalId: { notIn: notes.map((note) => note.externalId) },
      },
    });
  }
  await prisma.accountCrmLink.update({ where: { id: link.id }, data: { notesSyncedAt: now } });
}
