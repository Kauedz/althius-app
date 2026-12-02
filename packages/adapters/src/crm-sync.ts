// What the product does with a connected CRM: tell whether an account's company is in it (and so In CRM), bring its
// companies in, and read its notes. It speaks to the CRM only through `CrmProvider`, so nothing here names one.
import type { ConnectorProvider, CrmCompany, CrmProvider } from "@althius/adapter-kit";
import type {
  CheckAccountCrmResult,
  CrmMatchKind,
  CrmSuggestion,
  ImportFromCrmResult,
} from "@althius/contracts";
import {
  CRM_IMPORT_MAX_PAGES,
  CRM_IMPORT_PAGE_SIZE,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeDomain,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  accountsToCheckInCrm,
  activeCrmLink,
  linkAccountToCrm,
  lookupReceitaBatch,
  markCrmChecked,
  matchCrmCompany,
  noteCrmLinkMissing,
  noteCrmLinkSeen,
  replaceCrmNotes,
  toCrmLinkDto,
} from "@althius/db";
import {
  CrmUnavailable,
  createComposioCrmProvider,
  READABLE_CRMS,
} from "./composio-crm-provider.js";

type Db = Pick<PrismaClient, "targetAccount" | "accountCrmLink" | "accountNote" | "connection"> &
  Partial<Pick<PrismaClient, "$queryRaw">>;

export interface CrmSyncDeps {
  prisma: Db;
  /** Composio, once the deployment has it; `undefined` when it does not. */
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  now?: () => Date;
}

const nowOf = (deps: CrmSyncDeps) => (deps.now ?? (() => new Date()))();

/** How long before the CRM is asked again about a company that was not in it. */
const RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a tie goes without the CRM confirming the record. */
const RESEEN_MS = 24 * 60 * 60 * 1000;
/** How long the CRM's notes on an account are trusted before they are read again. */
const NOTES_MS = 6 * 60 * 60 * 1000;
const NOTES_PAGE = 50;
const NOTES_MAX_PAGES = 4;

export interface ConnectedCrm {
  provider: CrmProvider;
  userId: string;
}

/**
 * The CRMs the workspace has connected and can be read, one for each app. A person's own connection is the one used for
 * them; for a job that is nobody's the most recently connected one is.
 */
export async function connectedCrms(
  deps: CrmSyncDeps,
  spaceId: string,
  preferUserId?: string,
): Promise<ConnectedCrm[]> {
  const composio = await deps.composio().catch(() => undefined);
  if (!composio) return [];
  const rows = await deps.prisma.connection.findMany({
    where: {
      spaceId,
      connectorId: "composio",
      provider: { in: READABLE_CRMS },
      status: "connected",
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
  });
  const byApp = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const current = byApp.get(row.provider);
    if (
      !current ||
      (preferUserId && row.userId === preferUserId && current.userId !== preferUserId)
    ) {
      byApp.set(row.provider, row);
    }
  }
  return [...byApp.values()].flatMap((row) => {
    const provider = createComposioCrmProvider({
      composio,
      spaceId,
      userId: row.userId,
      connection: {
        id: row.id,
        provider: row.provider,
        displayName: row.displayName,
        providerRef: row.providerRef,
      },
    });
    return provider ? [{ provider, userId: row.userId }] : [];
  });
}

const suggestionOf = (provider: CrmProvider, company: CrmCompany): CrmSuggestion => ({
  provider: provider.provider,
  label: provider.label,
  externalId: company.externalId,
  name: company.name,
});

async function linkDto(deps: CrmSyncDeps, spaceId: string, accountId: string) {
  const link = await activeCrmLink(deps.prisma, spaceId, accountId);
  return link ? toCrmLinkDto(link) : null;
}

/**
 * Asks the connected CRMs about one account. A tie it already has is checked again (the second miss in a row ends
 * it); without one, the CRM is searched by site and then by name, and only a site or a CNPJ that fits ties it. A
 * company the name alone points to is offered, never tied. A CRM that does not answer changes nothing.
 */
export async function checkAccountInCrm(
  deps: CrmSyncDeps,
  input: { spaceId: string; accountId: string; crms: readonly ConnectedCrm[] },
): Promise<CheckAccountCrmResult> {
  const { spaceId, accountId, crms } = input;
  const now = nowOf(deps);
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: accountId, spaceId },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
  });
  if (!account) return { status: "not_found", link: null, suggestion: null };
  if (crms.length === 0)
    return { status: "no_crm", link: await linkDto(deps, spaceId, accountId), suggestion: null };

  const existing = await activeCrmLink(deps.prisma, spaceId, accountId);
  if (existing) {
    const crm = crms.find((entry) => entry.provider.provider === existing.provider);
    if (crm) {
      const company = await crm.provider.get(existing.externalId);
      if (company) await noteCrmLinkSeen(deps.prisma, existing, now, company.name);
      else await noteCrmLinkMissing(deps.prisma, existing);
      await markCrmChecked(deps.prisma, spaceId, accountId, now);
    }
    const link = await linkDto(deps, spaceId, accountId);
    return { status: link ? "linked" : "not_found", link, suggestion: null };
  }

  let suggestion: CrmSuggestion | null = null;
  for (const { provider } of crms) {
    const found: CrmCompany[] = [];
    if (account.domain) found.push(...(await provider.find({ domain: account.domain })));
    const bySite = matchCrmCompany(account, found);
    const match = bySite?.sure
      ? bySite
      : matchCrmCompany(account, [...found, ...(await provider.find({ name: account.name }))]);
    if (match?.sure) {
      const linked = await linkAccountToCrm(
        deps.prisma,
        spaceId,
        accountId,
        {
          provider: provider.provider,
          externalId: match.company.externalId,
          externalName: match.company.name,
          externalUrl: match.company.url,
          matchedBy: match.kind,
        },
        now,
      );
      if (linked.ok) {
        return {
          status: "linked",
          link: await linkDto(deps, spaceId, accountId),
          suggestion: null,
        };
      }
    } else if (match && !suggestion) {
      suggestion = suggestionOf(provider, match.company);
    }
  }
  await markCrmChecked(deps.prisma, spaceId, accountId, now);
  return suggestion
    ? { status: "suggested", link: null, suggestion }
    : { status: "not_found", link: null, suggestion: null };
}

/** A person says the company a CRM offered is the account's. The CRM is asked for it again, so only a real record ties. */
export async function confirmAccountCrm(
  deps: CrmSyncDeps,
  input: {
    spaceId: string;
    accountId: string;
    provider: string;
    externalId: string;
    crms: readonly ConnectedCrm[];
  },
): Promise<CheckAccountCrmResult> {
  const crm = input.crms.find((entry) => entry.provider.provider === input.provider);
  if (!crm) return { status: "no_crm", link: null, suggestion: null };
  const company = await crm.provider.get(input.externalId);
  if (!company) return { status: "not_found", link: null, suggestion: null };
  const linked = await linkAccountToCrm(
    deps.prisma,
    input.spaceId,
    input.accountId,
    {
      provider: input.provider,
      externalId: company.externalId,
      externalName: company.name,
      externalUrl: company.url,
      matchedBy: "manual",
    },
    nowOf(deps),
  );
  if (!linked.ok) return { status: "not_found", link: null, suggestion: null };
  return {
    status: "linked",
    link: await linkDto(deps, input.spaceId, input.accountId),
    suggestion: null,
  };
}

/** Reads the CRM's notes on an account's company into the account. A CRM that fails leaves the notes as they were. */
export async function syncAccountNotes(
  deps: CrmSyncDeps,
  input: { spaceId: string; accountId: string; crms: readonly ConnectedCrm[] },
): Promise<boolean> {
  const link = await activeCrmLink(deps.prisma, input.spaceId, input.accountId);
  const crm = link && input.crms.find((entry) => entry.provider.provider === link.provider);
  if (!link || !crm) return false;
  const notes = [];
  let cursor: string | null = null;
  let complete = false;
  for (let page = 0; page < NOTES_MAX_PAGES; page += 1) {
    const read = await crm.provider.notes(link.externalId, { cursor, limit: NOTES_PAGE });
    notes.push(...read.items);
    cursor = read.next;
    if (!cursor) {
      complete = true;
      break;
    }
  }
  await replaceCrmNotes(
    deps.prisma,
    input.spaceId,
    link,
    notes.flatMap((note) => {
      const at = new Date(note.occurredAt);
      return Number.isNaN(at.getTime())
        ? []
        : [
            {
              externalId: note.externalId,
              body: note.body,
              authorName: note.authorName,
              occurredAt: at,
            },
          ];
    }),
    complete,
    nowOf(deps),
  );
  return true;
}

/**
 * Reads a CRM's companies, a few pages at a time, and brings in the ones the workspace does not have. A company with
 * the CNPJ or the site of an account is that account: it is tied and nothing is added. One only the name matches is
 * left alone. With `dryRun` nothing is written, so a person sees the count first.
 */
export async function importFromCrm(
  deps: CrmSyncDeps,
  input: {
    spaceId: string;
    userId: string;
    crm: CrmProvider;
    cursor?: string | undefined;
    dryRun: boolean;
    includeUnmatched?: boolean;
  },
): Promise<ImportFromCrmResult> {
  const { spaceId, userId, crm, dryRun, includeUnmatched = true } = input;
  const receitaAvailable = typeof deps.prisma.$queryRaw === "function";
  const result = {
    scanned: 0,
    created: 0,
    existing: 0,
    possible: 0,
    failed: 0,
    receitaMatched: 0,
    receitaUnmatched: 0,
    unmatchedNames: [] as string[],
    next: null as string | null,
  };
  let cursor: string | null = input.cursor ?? null;
  for (let page = 0; page < CRM_IMPORT_MAX_PAGES; page += 1) {
    const read = await crm.list({ cursor, limit: CRM_IMPORT_PAGE_SIZE });
    result.scanned += read.items.length;
    await importPage(
      deps,
      { spaceId, userId, crm, dryRun, includeUnmatched, receitaAvailable },
      read.items,
      result,
    );
    cursor = read.next;
    if (!cursor) break;
  }
  return {
    scanned: result.scanned,
    created: result.created,
    existing: result.existing,
    possible: result.possible,
    failed: result.failed,
    ...(receitaAvailable
      ? {
          receitaMatched: result.receitaMatched,
          receitaUnmatched: result.receitaUnmatched,
          unmatchedNames: result.unmatchedNames,
        }
      : {}),
    next: cursor,
  };
}

async function importPage(
  deps: CrmSyncDeps,
  scope: {
    spaceId: string;
    userId: string;
    crm: CrmProvider;
    dryRun: boolean;
    includeUnmatched: boolean;
    receitaAvailable: boolean;
  },
  companies: readonly CrmCompany[],
  result: {
    created: number;
    existing: number;
    possible: number;
    failed: number;
    receitaMatched: number;
    receitaUnmatched: number;
    unmatchedNames: string[];
  },
) {
  const { spaceId, userId, crm, dryRun, includeUnmatched, receitaAvailable } = scope;
  const tied = await deps.prisma.accountCrmLink.findMany({
    where: {
      spaceId,
      provider: crm.provider,
      externalId: { in: companies.map((company) => company.externalId) },
    },
    select: { externalId: true },
  });
  const alreadyTied = new Set(tied.map((link) => link.externalId));
  const fresh = companies.filter((company) => !alreadyTied.has(company.externalId));
  result.existing += companies.length - fresh.length;
  const sites = fresh.flatMap((company) =>
    company.website ? [normalizeDomain(company.website)] : [],
  );
  const cnpjs = fresh.flatMap((company) => (company.cnpj ? [normalizeCnpj(company.cnpj)] : []));
  const known = await deps.prisma.targetAccount.findMany({
    where: {
      spaceId,
      OR: [
        { domain: { in: sites.filter((site): site is string => Boolean(site)) } },
        { legalIdentifier: { in: cnpjs.filter((cnpj): cnpj is string => Boolean(cnpj)) } },
      ],
    },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
  });

  const receitaHits = receitaAvailable
    ? await lookupReceitaBatch(
        deps.prisma as Pick<PrismaClient, "$queryRaw">,
        fresh.map((company) => ({
          key: company.externalId,
          cnpj: company.cnpj,
          domain: company.website,
          name: company.name,
        })),
      )
    : new Map();

  for (const company of fresh) {
    try {
      const own = known.find((account) => {
        const byCnpj = company.cnpj && account.legalIdentifier === normalizeCnpj(company.cnpj);
        const bySite = company.website && account.domain === normalizeDomain(company.website);
        return Boolean(byCnpj || bySite);
      });
      if (own) {
        result.existing += 1;
        if (!dryRun) {
          const kind: CrmMatchKind =
            company.cnpj && own.legalIdentifier === normalizeCnpj(company.cnpj) ? "cnpj" : "domain";
          const linked = await linkAccountToCrm(
            deps.prisma,
            spaceId,
            own.id,
            {
              provider: crm.provider,
              externalId: company.externalId,
              externalName: company.name,
              externalUrl: company.url,
              matchedBy: kind,
            },
            nowOf(deps),
          );
          if (!linked.ok) result.failed += 1;
        }
        continue;
      }
      const sameName = await deps.prisma.targetAccount.findMany({
        where: { spaceId, name: { equals: company.name, mode: "insensitive" } },
        select: { name: true },
        take: 5,
      });
      const wanted = normalizeCompanyName(company.name);
      if (wanted && sameName.some((account) => normalizeCompanyName(account.name) === wanted)) {
        result.possible += 1;
        continue;
      }

      const receitaHit = receitaHits.get(company.externalId);
      const isReceitaActive = Boolean(receitaHit?.match.active);
      if (receitaAvailable) {
        if (isReceitaActive) {
          result.receitaMatched += 1;
        } else {
          result.receitaUnmatched += 1;
          if (result.unmatchedNames.length < 20) {
            result.unmatchedNames.push(company.name.slice(0, 120));
          }
          if (!includeUnmatched) continue;
        }
      }

      if (dryRun) {
        result.created += 1;
        continue;
      }

      const matched = isReceitaActive ? receitaHit?.match : null;
      const domain =
        (company.website ? normalizeDomain(company.website) : null) ?? matched?.website ?? null;
      const legalIdentifier =
        (company.cnpj ? normalizeCnpj(company.cnpj) : null) ?? matched?.cnpj ?? null;
      const segment =
        (company.sector ? company.sector.slice(0, 80) : null) ??
        (matched?.cnaeText ? matched.cnaeText.slice(0, 80) : null);
      const location =
        matched && (matched.city || matched.state)
          ? {
              country: "BR",
              source: "receita",
              ...(matched.city ? { city: matched.city } : {}),
              ...(matched.state ? { state: matched.state } : {}),
            }
          : undefined;
      const registryData = matched
        ? {
            legalName: matched.legalName ?? company.name.slice(0, 200),
            status: "ATIVA",
            ...(matched.size ? { size: matched.size } : {}),
          }
        : undefined;

      const row = await deps.prisma.targetAccount.create({
        data: {
          spaceId,
          name: company.name.slice(0, 200),
          domain,
          legalIdentifier,
          segment,
          ...(location ? { location } : {}),
          ...(registryData ? { registryData } : {}),
          createdByUserId: userId,
          assignedUserId: userId,
        },
        select: { id: true },
      });
      const linked = await linkAccountToCrm(
        deps.prisma,
        spaceId,
        row.id,
        {
          provider: crm.provider,
          externalId: company.externalId,
          externalName: company.name,
          externalUrl: company.url,
          matchedBy: "import",
        },
        nowOf(deps),
      );
      if (linked.ok) result.created += 1;
      else result.failed += 1;
    } catch {
      // One company the platform refuses (a site another account has) does not stop the rest.
      result.failed += 1;
    }
  }
}

/** What one pass of the periodic job did, for the log. */
export interface CrmReconcileResult {
  spaces: number;
  verified: number;
  checked: number;
  notes: number;
}

/**
 * The periodic pass, run by the one instance that holds the reconciliation lock: in each workspace with a CRM
 * connected, a few ties are confirmed again, a few accounts never asked about are asked, and a few accounts' notes are
 * read again. Small batches, one workspace after another, so a CRM's limits are never what a pass runs into.
 */
export async function reconcileCrm(
  deps: CrmSyncDeps,
  options: { batch?: number } = {},
): Promise<CrmReconcileResult> {
  const batch = options.batch ?? 20;
  const now = nowOf(deps);
  const out: CrmReconcileResult = { spaces: 0, verified: 0, checked: 0, notes: 0 };
  const connected = await deps.prisma.connection.findMany({
    where: { connectorId: "composio", provider: { in: READABLE_CRMS }, status: "connected" },
    select: { spaceId: true },
    distinct: ["spaceId"],
  });
  for (const { spaceId } of connected) {
    const crms = await connectedCrms(deps, spaceId);
    if (crms.length === 0) continue;
    out.spaces += 1;
    try {
      const stale = await deps.prisma.accountCrmLink.findMany({
        where: {
          spaceId,
          status: "active",
          OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now.getTime() - RESEEN_MS) } }],
        },
        orderBy: { lastSeenAt: { sort: "asc", nulls: "first" } },
        take: batch,
      });
      for (const link of stale) {
        await checkAccountInCrm(deps, { spaceId, accountId: link.accountId, crms });
        out.verified += 1;
      }
      const unasked = await accountsToCheckInCrm(
        deps.prisma,
        spaceId,
        new Date(now.getTime() - RECHECK_MS),
        batch,
      );
      for (const account of unasked) {
        // Nothing to tell it by: asking would only be a name match, which never ties.
        if (!account.domain && !account.legalIdentifier) {
          await markCrmChecked(deps.prisma, spaceId, account.id, now);
          continue;
        }
        await checkAccountInCrm(deps, { spaceId, accountId: account.id, crms });
        out.checked += 1;
      }
      const unread = await deps.prisma.accountCrmLink.findMany({
        where: {
          spaceId,
          status: "active",
          OR: [
            { notesSyncedAt: null },
            { notesSyncedAt: { lt: new Date(now.getTime() - NOTES_MS) } },
          ],
        },
        orderBy: { notesSyncedAt: { sort: "asc", nulls: "first" } },
        take: Math.max(1, Math.floor(batch / 2)),
      });
      for (const link of unread) {
        if (await syncAccountNotes(deps, { spaceId, accountId: link.accountId, crms }))
          out.notes += 1;
      }
    } catch (error) {
      // A CRM that is down waits for the next pass; the other workspaces go on.
      if (!(error instanceof CrmUnavailable)) throw error;
    }
  }
  return out;
}
