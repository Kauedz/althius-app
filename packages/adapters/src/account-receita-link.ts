import { AccountLocationSchema, type CompanyRegistry, normalizeDomain } from "@althius/contracts";
import {
  type CnpjBaseResult,
  cnpjCandidatesForPlaces,
  cnpjEstablishmentsByRoots,
  cnpjNameIndexReady,
  cnpjRootsByEmailDomain,
  FREE_EMAIL_DOMAINS,
  isCnpjPlaceholderName,
  type PrismaClient,
  setAccountRegistry,
} from "@althius/db";
import { companyOfBase, foldKey } from "./cnpj-base.js";
import { namePatterns, nameWords } from "./platform-maps-discovery.js";

/**
 * Every person the platform finds belongs to an account, and every account should be a company of the Receita base.
 * An account that came without a CNPJ (from a people search, a CRM, an import, a person typing it) is looked up in the
 * base by its site, by its people's work e-mails and by its name, and tied to the company only when one company fits.
 */
export type ReceitaLinkDb = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "targetAccount">;

/** An account without a CNPJ is asked again after this long, since its people and site may have changed. */
export const RECEITA_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
/** A domain the registry gives to more companies than this is an accountant's or a host's, not the company's. */
const MAX_ROOTS_PER_DOMAIN = 3;

const FREE = new Set<string>(FREE_EMAIL_DOMAINS);
const SUFFIXES = new Set(["ltda", "sa", "me", "epp", "eireli", "mei", "s", "a"]);

/** A name with accents, punctuation and company-type words taken out, to compare whole names. */
function bareName(name: string | null | undefined): string {
  if (!name || isCnpjPlaceholderName(name)) return "";
  return foldKey(name)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((word) => word && !SUFFIXES.has(word))
    .join("");
}

/** The account's name and the registry's share a distinctive word, or one name holds the other. */
function namesAgree(name: string, row: CnpjBaseResult): boolean {
  const mine = bareName(name);
  const theirs = [bareName(row.tradeName), bareName(row.legalName)].filter(Boolean);
  if (mine && theirs.some((other) => other.includes(mine) || mine.includes(other))) return true;
  const words = new Set(nameWords(name));
  return nameWords(`${row.tradeName ?? ""} ${row.legalName ?? ""}`).some((word) => words.has(word));
}

/** The same whole name, as the registry keeps the trade or the legal name. */
function sameName(name: string, row: CnpjBaseResult): boolean {
  const mine = bareName(name);
  return Boolean(mine) && (mine === bareName(row.tradeName) || mine === bareName(row.legalName));
}

type Place = { city?: string | undefined; state?: string | undefined } | null;

/** The establishment where the account is, or else the head office. */
function establishmentOf(rows: CnpjBaseResult[], place: Place): CnpjBaseResult | null {
  const state = place?.state?.toUpperCase();
  const city = place?.city ? foldKey(place.city) : "";
  const inState = state ? rows.filter((row) => row.state === state) : rows;
  const inCity = city ? inState.filter((row) => foldKey(row.cityName) === city) : [];
  const pick = (list: CnpjBaseResult[]) => list.find((row) => row.headOffice) ?? list[0];
  return pick(inCity) ?? pick(inState) ?? pick(rows) ?? null;
}

/** The work domains to look up: the account's site first, then its people's e-mail domains that are no webmail. */
function domainsOf(domain: string | null, emails: string[]): { domain: string; own: boolean }[] {
  const own = domain ? normalizeDomain(domain) : null;
  const seen = new Set<string>();
  const out: { domain: string; own: boolean }[] = [];
  if (own) {
    seen.add(own);
    out.push({ domain: own, own: true });
  }
  for (const email of emails) {
    const at = email.lastIndexOf("@");
    const found = at > 0 ? normalizeDomain(email.slice(at + 1)) : null;
    if (!found || FREE.has(found) || seen.has(found)) continue;
    seen.add(found);
    out.push({ domain: found, own: false });
  }
  return out;
}

/**
 * The one active company of the Receita base this account is, or null when none or several fit:
 *   1. the account's site is the e-mail domain of one company in the registry;
 *   2. a person's work e-mail domain is that of one company whose name agrees with the account's;
 *   3. the account's whole name is the trade or legal name of one company in its state (and city, when known).
 */
export async function findReceitaCompany(
  db: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  account: { name: string; domain: string | null; location: Place },
  emails: string[] = [],
): Promise<CnpjBaseResult | null> {
  for (const { domain, own } of domainsOf(account.domain, emails)) {
    const roots = await cnpjRootsByEmailDomain(db, domain, MAX_ROOTS_PER_DOMAIN + 1);
    if (roots.length === 0 || roots.length > MAX_ROOTS_PER_DOMAIN) continue;
    const rows = await cnpjEstablishmentsByRoots(db, roots, 50);
    const fitting = [
      ...new Set(
        rows
          .filter((row) => (own && roots.length === 1) || namesAgree(account.name, row))
          .map((row) => row.root),
      ),
    ];
    if (fitting.length !== 1) continue;
    const found = establishmentOf(
      rows.filter((row) => row.root === fitting[0]),
      account.location,
    );
    if (found) return found;
  }

  const state = account.location?.state?.toUpperCase();
  const patterns = namePatterns(account.name);
  if (!state || patterns.length === 0 || !bareName(account.name)) return null;
  if (!(await cnpjNameIndexReady(db).catch(() => false))) return null;
  const city = account.location?.city ? foldKey(account.location.city) : undefined;
  const rows = await cnpjCandidatesForPlaces(db, {
    state,
    ...(city ? { cityKey: city } : {}),
    cnaes: [],
    anyCnae: true,
    phones: [],
    namePatterns: patterns,
    nameIndexed: true,
    limit: 50,
  }).catch(() => []);
  const same = rows.filter((row) => sameName(account.name, row));
  if (new Set(same.map((row) => row.root)).size !== 1) return null;
  return establishmentOf(same, account.location);
}

/** What the registry says about the company, the way the account keeps it. */
export function registryOfBase(row: CnpjBaseResult): CompanyRegistry {
  const company = companyOfBase(row);
  const { location, profile } = company;
  const tradeName = isCnpjPlaceholderName(row.tradeName) ? undefined : row.tradeName?.trim();
  const legalName = isCnpjPlaceholderName(row.legalName) ? undefined : row.legalName?.trim();
  const entries: Partial<CompanyRegistry> = {
    legalName: legalName || company.name,
    tradeName,
    status: "ATIVA",
    openedAt: row.openedAt ?? undefined,
    mainActivity: profile?.cnae?.description,
    cnaeCode: row.mainCnae || undefined,
    city: location?.city,
    state: row.state,
    street: location?.street,
    number: location?.number,
    complement: location?.complement,
    district: location?.district,
    postalCode: row.postalCode ?? undefined,
    phone: row.phone ?? undefined,
    size: profile?.size,
    simples: row.simples ?? undefined,
    mei: row.mei ?? undefined,
    capital: row.capital ?? undefined,
    branch: row.headOffice ? "matriz" : "filial",
  };
  return Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== undefined && value !== ""),
  ) as CompanyRegistry;
}

/**
 * Ties accounts with people and no CNPJ to their Receita company. Each account is claimed in Postgres before it is
 * looked up, so several workers never ask for the same one, and one that fits no company waits a week to be asked again.
 */
export async function linkAccountsToReceita(deps: {
  prisma: ReceitaLinkDb;
  now?: Date;
  batch?: number;
  onLinked?: (spaceId: string) => void | Promise<void>;
}): Promise<{ checked: number; linked: number }> {
  const now = deps.now ?? new Date();
  const due = {
    legalIdentifier: null,
    archivedAt: null,
    OR: [
      { receitaCheckedAt: null },
      { receitaCheckedAt: { lt: new Date(now.getTime() - RECEITA_RECHECK_MS) } },
    ],
  };
  const accounts = await deps.prisma.targetAccount.findMany({
    where: { ...due, contacts: { some: {} } },
    select: {
      id: true,
      spaceId: true,
      name: true,
      domain: true,
      location: true,
      contacts: { where: { email: { not: null } }, select: { email: true }, take: 20 },
    },
    orderBy: [{ receitaCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: deps.batch ?? 25,
  });
  let checked = 0;
  let linked = 0;
  for (const account of accounts) {
    const claim = await deps.prisma.targetAccount.updateMany({
      where: { id: account.id, ...due },
      data: { receitaCheckedAt: now },
    });
    if (claim.count !== 1) continue;
    checked += 1;
    const location = AccountLocationSchema.safeParse(account.location).data ?? null;
    const emails = account.contacts.flatMap((contact) => (contact.email ? [contact.email] : []));
    const found = await findReceitaCompany(deps.prisma, { ...account, location }, emails).catch(
      () => null,
    );
    if (!found) continue;
    // A CNPJ a person typed while the base was asked stays: only an account still without one is tied.
    const still = await deps.prisma.targetAccount.count({
      where: { id: account.id, spaceId: account.spaceId, legalIdentifier: null },
    });
    if (still !== 1) continue;
    const saved = await setAccountRegistry(
      deps.prisma,
      account.spaceId,
      account.id,
      found.cnpj,
      registryOfBase(found),
    );
    if (!saved) continue;
    linked += 1;
    await deps.onLinked?.(account.spaceId);
  }
  return { checked, linked };
}
