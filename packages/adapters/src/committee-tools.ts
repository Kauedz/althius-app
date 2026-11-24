import type { CommitteeProviders, ContactDatumOrigin } from "@althius/contracts";
import {
  COMMITTEE_MEMBER_CREDITS,
  CommitteeProvidersSchema,
  normalizeCompanyName,
  normalizeDomain,
} from "@althius/contracts";
import { committeeRoleTitles } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import { addContactToAccount } from "@althius/db";
import { getLogger } from "@althius/logging";
import { COMMITTEE_DEADLINE_MS, COMMITTEE_SAVE_RESERVE_MS } from "./chained-enrichment.js";
import {
  CONNECTED_COMMITTEE_APPS,
  type ConnectedCommitteeApp,
  type ConnectedCommitteeSource,
  isPersonalEmail,
} from "./committee-connected-providers.js";
import { findCommitteeCandidates } from "./committee-fallback.js";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";
import { enrichmentBotError } from "./enrichment.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { classifyPersona } from "./persona-classifier.js";

const NO_PEOPLE = "people is a number from 1 to 10.";
const DEFAULT_PEOPLE = 3;
const MAX_PEOPLE = 10;
const MAX_ROLES = 5;
/** What a person's search may bring besides the profile; each one is looked for, and charged, only when asked for. */
const DETAILS = ["email", "phone"] as const;

type DetailCapability = "emails" | "phones";
type SourceName = "althius" | ConnectedCommitteeApp;
type SourceCounts = { people: number; emails: number; phones: number };

/** Where a person or one of their details came from. */
type SourceOrigin = { kind: "althius" } | { kind: "connected_app"; app: ConnectedCommitteeApp };

const ALTHIUS: SourceOrigin = { kind: "althius" };

interface Candidate {
  member: EnrichedMember;
  origin: SourceOrigin;
  emailOrigin?: SourceOrigin;
  phoneOrigin?: SourceOrigin;
}

interface Resolution {
  providers: CommitteeProviders;
  connected: Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined;
  unavailable: ConnectedCommitteeApp[];
  /** Chosen apps whose connection was revoked or stopped working. */
  reconnect: ConnectedCommitteeApp[];
  sources: Record<SourceName, SourceCounts>;
  /** Set when a connected app's call was cut at the search's deadline. */
  appsCut: boolean;
  explicit: boolean;
}

interface FoundDetail {
  email?: string;
  emailVerified: boolean;
  emailOrigin?: SourceOrigin;
  phone?: string;
  phoneOrigin?: SourceOrigin;
}

const emptyCounts = (): SourceCounts => ({ people: 0, emails: 0, phones: 0 });
const emptySources = (): Record<SourceName, SourceCounts> => ({
  althius: emptyCounts(),
  apollo: emptyCounts(),
  clay: emptyCounts(),
  hunter: emptyCounts(),
});

/**
 * Whether a contact name is a generic department, role, or generic email (e.g. "Atendimento...", "Contato comercial...", "contato@...").
 * Such entries must never be treated or saved as human committee contacts.
 */
export function isGenericContactName(name: string): boolean {
  if (!name?.trim()) return true;
  const clean = name.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (
    /^(atendimento|contato\s+comercial|comercial|sac|suporte|vendas|contato)(\s|[-—–:/]|$)/i.test(
      clean,
    )
  ) {
    return true;
  }
  if (/^(atendimento|contato|comercial|sac|suporte|vendas)@/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Checks whether an enriched member belongs to the target account.
 * Matches if:
 * - company domain or email domain equals the account domain
 * - normalized company name contains or is contained in the account name
 * Discards members whose current company or domain is known and conflicts with the account.
 */
export function memberMatchesAccount(
  member: EnrichedMember,
  account: { name: string; domain: string | null },
): boolean {
  const accountDomain = account.domain ? normalizeDomain(account.domain) : null;

  if (member.companyDomain && accountDomain) {
    const memberDomain = normalizeDomain(member.companyDomain);
    if (memberDomain && memberDomain === accountDomain) return true;
  }

  if (member.email && accountDomain) {
    const at = member.email.lastIndexOf("@");
    if (at >= 0) {
      const emailDomain = normalizeDomain(member.email.slice(at + 1));
      if (emailDomain && emailDomain === accountDomain) return true;
    }
  }

  if (member.company) {
    const companyNorm = normalizeCompanyName(member.company);
    const accountNorm = normalizeCompanyName(account.name);
    if (companyNorm && accountNorm) {
      if (companyNorm.includes(accountNorm) || accountNorm.includes(companyNorm)) {
        return true;
      }
    }
    return false;
  }

  if (member.companyDomain && accountDomain) {
    return false;
  }

  if (member.email && accountDomain) {
    const at = member.email.lastIndexOf("@");
    if (at >= 0) {
      const emailDomain = normalizeDomain(member.email.slice(at + 1));
      if (emailDomain && emailDomain !== accountDomain && !isPersonalEmail(member.email)) {
        return false;
      }
    }
  }

  return true;
}

function optionalText(value: unknown, max = 300): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

const foldName = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
const profileKey = (url: string | undefined) => url?.toLowerCase().replace(/\/+$/, "") || undefined;

/** The same person however a source spells them, for the contacts the account already has. */
function personKey(person: { name: string; email?: string | null; linkedinUrl?: string | null }) {
  return (
    profileKey(person.linkedinUrl ?? undefined) ||
    person.email?.toLowerCase() ||
    foldName(person.name)
  );
}

/** What a lookup that may fail adds: a failure is a miss, never a reason to lose the people already found. */
async function attempt<T>(lookup: () => Promise<T>): Promise<T | undefined> {
  try {
    return await lookup();
  } catch {
    return undefined;
  }
}

/** Any e-mail a source found, personal or professional. */
const anyEmail = (value: unknown): string | undefined => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.includes("@") ? email : undefined;
};

/** The sources chosen for a capability, in order: the platform first, then the connected apps. */
function chosenSources(
  capability: "profiles" | DetailCapability,
  resolution: Resolution,
): SourceOrigin[] {
  const choice = resolution.providers[capability] ?? "althius";
  const sources: SourceOrigin[] = [];
  if (choice === "althius" || choice === "all") sources.push(ALTHIUS);
  for (const app of CONNECTED_COMMITTEE_APPS) {
    if ((choice === "all" || choice === app) && resolution.connected?.has(app)) {
      sources.push({ kind: "connected_app", app });
    }
  }
  return sources;
}

/**
 * The connected apps cut at the search's deadline, like the platform's own lookups, so asking every source never makes
 * the search outlast it. A call cut short is a miss.
 */
function appsWithinDeadline(
  connected: Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined,
  deadlineAt: number,
  onCut: () => void,
): Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined {
  if (!connected) return undefined;
  const cut = <T>(call: () => Promise<T>, miss: T): Promise<T> => {
    const left = deadlineAt - Date.now();
    if (left <= 0) {
      onCut();
      return Promise.resolve(miss);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      call(),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          onCut();
          resolve(miss);
        }, left);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  return new Map(
    [...connected].map(([app, source]): [ConnectedCommitteeApp, ConnectedCommitteeSource] => {
      const { workEmail, phone } = source;
      return [
        app,
        {
          app,
          people: (lookup) => cut(() => source.people(lookup), []),
          ...(workEmail
            ? { workEmail: (lookup) => cut(() => workEmail.call(source, lookup), null) }
            : {}),
          ...(phone ? { phone: (lookup) => cut(() => phone.call(source, lookup), null) } : {}),
        },
      ];
    }),
  );
}

function resolveProviders(input: {
  args: Record<string, unknown>;
  connected?: Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined;
  reconnect?: ConnectedCommitteeApp[] | undefined;
}): Resolution {
  const parsed = CommitteeProvidersSchema.safeParse(input.args.providers);
  const providers = parsed.success ? parsed.data : {};
  const unavailable = new Set<ConnectedCommitteeApp>();
  for (const capability of ["profiles", "emails", "phones"] as const) {
    const choice = providers[capability] ?? "althius";
    for (const app of CONNECTED_COMMITTEE_APPS) {
      if ((choice === "all" || choice === app) && !input.connected?.has(app)) unavailable.add(app);
    }
  }
  const reconnect = [...unavailable].filter((app) => input.reconnect?.includes(app));
  const resolution: Resolution = {
    providers,
    connected: undefined,
    unavailable: [...unavailable].filter((app) => !reconnect.includes(app)),
    reconnect,
    sources: emptySources(),
    explicit: parsed.success,
    appsCut: false,
  };
  resolution.connected = appsWithinDeadline(
    input.connected,
    Date.now() + COMMITTEE_DEADLINE_MS - COMMITTEE_SAVE_RESERVE_MS,
    () => {
      resolution.appsCut = true;
    },
  );
  return resolution;
}

function countFound(
  resolution: Resolution,
  reported: Array<{ profile: SourceOrigin; email?: SourceOrigin; phone?: SourceOrigin }>,
) {
  for (const entry of reported) {
    const add = (origin: SourceOrigin | undefined, field: keyof SourceCounts) => {
      if (!origin) return;
      resolution.sources[origin.kind === "althius" ? "althius" : origin.app][field] += 1;
    };
    add(entry.profile, "people");
    add(entry.email, "emails");
    add(entry.phone, "phones");
  }
}

/** The source breakdown and the note about an app the person chose but has not connected go on every answer. */
function withExtras<T extends object>(answer: T, resolution: Resolution): T {
  const notConnected = resolution.unavailable.length
    ? `${resolution.unavailable.join(", ")} ${resolution.unavailable.length === 1 ? "is" : "are"} not connected in this space. Tell the person, in their language, that the app they chose is not connected here and ask whether to use another one; do not name any other supplier.`
    : undefined;
  const reconnect = resolution.reconnect.length
    ? `The connection to ${resolution.reconnect.join(", ")} was revoked or stopped working. Tell the person, in their language, to reconnect it in the integrations settings and ask whether to go on without it meanwhile; do not name any other supplier.`
    : undefined;
  const guidance = [notConnected, reconnect].filter(Boolean).join(" ") || undefined;
  if (!resolution.explicit && !guidance) return answer;
  const previous =
    "guidance" in answer && typeof answer.guidance === "string" ? answer.guidance : "";
  return {
    ...answer,
    ...(resolution.explicit ? { sources: resolution.sources } : {}),
    ...(guidance
      ? {
          ...(resolution.unavailable.length
            ? { unavailableProviders: resolution.unavailable }
            : {}),
          ...(resolution.reconnect.length ? { reconnectProviders: resolution.reconnect } : {}),
          guidance: [previous, guidance].filter(Boolean).join(" "),
        }
      : {}),
  } as T;
}

/** Any e-mail is kept, personal or professional; the first one found ends the search, so no extra lookup is paid for. */
async function findDetails(
  provider: EnrichmentProvider,
  connected: Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined,
  sources: { email: SourceOrigin[]; phone: SourceOrigin[] },
  lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    linkedinUrl?: string;
  },
  have: {
    email?: string;
    phone?: string;
    emailOrigin?: SourceOrigin;
    phoneOrigin?: SourceOrigin;
  },
  want: { email: boolean; phone: boolean },
  onCost: (micros: number) => void,
): Promise<FoundDetail> {
  // An address that cannot take mail is dropped here, before it is saved or charged, and the next source is asked.
  const deliverable = async (value: string | undefined) =>
    value && (await attempt(async () => provider.checkEmail?.(value))) !== "invalid"
      ? value
      : undefined;
  let email = want.email ? await deliverable(have.email) : undefined;
  let emailOrigin = email ? have.emailOrigin : undefined;
  let emailVerified = false;
  let phone = want.phone ? have.phone : undefined;
  let phoneOrigin = want.phone ? have.phoneOrigin : undefined;

  for (const origin of sources.email) {
    if (!want.email || email) continue;
    if (origin.kind === "althius") {
      let verified = false;
      const found = await deliverable(
        await attempt(async () => {
          const result = await provider.workEmail(lookup, onCost);
          verified = result?.verified === true;
          return anyEmail(result?.email);
        }),
      );
      if (found) {
        email = found;
        emailOrigin = origin;
        emailVerified = verified;
      }
    } else {
      const found = await deliverable(
        await attempt(async () => anyEmail(await connected?.get(origin.app)?.workEmail?.(lookup))),
      );
      if (found) {
        email = found;
        emailOrigin = origin;
      }
    }
  }

  const phoneLookup = { ...lookup, ...(email ? { email } : {}) };
  for (const origin of sources.phone) {
    if (!want.phone || phone) continue;
    if (origin.kind === "althius") {
      const found = await attempt(
        async () => (await provider.phone(phoneLookup, onCost))?.trim() || undefined,
      );
      if (found) {
        phone = found;
        phoneOrigin = origin;
      }
    } else {
      const found = await attempt(
        async () => (await connected?.get(origin.app)?.phone?.(phoneLookup))?.trim() || undefined,
      );
      if (found) {
        phone = found;
        phoneOrigin = origin;
      }
    }
  }

  return { email, emailVerified, emailOrigin, phone, phoneOrigin };
}

const datumOrigin = (
  origin: SourceOrigin | undefined,
  confidence: ContactDatumOrigin["confidence"] = "probable",
): ContactDatumOrigin | undefined => {
  if (!origin) return undefined;
  return origin.kind === "althius"
    ? { source: "platform_ai", confidence }
    : { source: "connected_app", confidence };
};

/** One person found by two sources is one person: the first non-empty value of each field wins. */
function mergeCandidates(candidates: Candidate[]): Candidate[] {
  const merged: Candidate[] = [];
  const byLinkedin = new Map<string, number>();
  const byEmail = new Map<string, number>();
  const byName = new Map<string, number>();
  const fields = [
    "fullName",
    "title",
    "company",
    "companyDomain",
    "linkedinUrl",
    "email",
    "phone",
  ] as const;

  for (const candidate of candidates) {
    const linkedin = profileKey(candidate.member.linkedinUrl);
    const email = candidate.member.email?.toLowerCase();
    const name = `${foldName(candidate.member.fullName)}|${foldName(candidate.member.company ?? "")}`;
    const found = [
      linkedin ? byLinkedin.get(linkedin) : undefined,
      email ? byEmail.get(email) : undefined,
      byName.get(name),
    ].find((index): index is number => index !== undefined);

    if (found === undefined) {
      const index = merged.length;
      merged.push(candidate);
      if (linkedin) byLinkedin.set(linkedin, index);
      if (email) byEmail.set(email, index);
      byName.set(name, index);
      continue;
    }

    const target = merged[found];
    if (!target) continue;
    for (const field of fields) {
      if (target.member[field] || !candidate.member[field]) continue;
      target.member = { ...target.member, [field]: candidate.member[field] };
      if (field === "email") target.emailOrigin = candidate.emailOrigin;
      if (field === "phone") target.phoneOrigin = candidate.phoneOrigin;
    }
  }
  return merged;
}

/**
 * Looks up the e-mail and the phone of people the account already has, such as the partners the public registry
 * listed, and fills them in. The profile is not bought again, so a detail is charged only when the platform found it;
 * one found by a connected app is free. A detail the person already has is left as it is.
 */
async function completeContacts(
  input: Parameters<typeof findCommittee>[0],
  account: { id: string; name: string; domain: string | null },
  contactIds: string[],
  details: { wantEmail: boolean; wantPhone: boolean },
  resolution: Resolution,
) {
  const rows = await input.prisma.targetContact.findMany({
    where: { id: { in: contactIds }, accountId: account.id, spaceId: input.context.spaceId },
    select: { id: true, name: true, role: true, email: true, phone: true, linkedinUrl: true },
  });
  // Only who is missing what was asked for is looked up.
  const todo = rows.filter(
    (row) => (details.wantEmail && !row.email) || (details.wantPhone && !row.phone),
  );
  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const provider = input.provider.scoped?.({ organizationId }) ?? input.provider;

  let domain = account.domain ?? undefined;
  let lookupCost = 0;
  if (!domain && account.name) {
    const company = await attempt(async () =>
      provider.company({ name: account.name }, (micros) => {
        lookupCost += micros;
      }),
    );
    domain = company?.domain ?? undefined;
  }

  const emailSources = chosenSources("emails", resolution);
  const phoneSources = chosenSources("phones", resolution);
  const people: Array<{ name: string; email?: string; phone?: string; contactId: string }> = [];
  const reported: Array<{ profile: SourceOrigin; email?: SourceOrigin; phone?: SourceOrigin }> = [];
  let creditsSpent = 0;
  let noCredits = false;
  let costRecorded = false;

  const charge = async (kind: "email" | "phone", index: number, micros: number) => {
    if (noCredits) return false;
    const credits = COMMITTEE_MEMBER_CREDITS[kind];
    const spent = await input.credits.spend({
      organizationId,
      credits,
      action: "enrich.committee_member",
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `spend:${input.effectKey}:${index}:${kind}`,
    });
    if (!spent.ok) {
      noCredits = true;
      return false;
    }
    creditsSpent += credits;
    if (spent.entryId && !costRecorded) {
      costRecorded = true;
      await input.credits.recordCost(spent.entryId, BigInt(micros));
    }
    return true;
  };

  for (const [index, row] of todo.entries()) {
    let cost = 0;
    const onCost = (micros: number) => {
      cost += micros;
    };
    const lookupBase = {
      ...(row.linkedinUrl ? { linkedinUrl: row.linkedinUrl } : {}),
      fullName: row.name,
      ...(domain ? { domain } : {}),
    };
    if (!row.linkedinUrl && !domain) continue;

    const found = await findDetails(
      provider,
      resolution.connected,
      { email: emailSources, phone: phoneSources },
      lookupBase,
      {
        email: anyEmail(row.email),
        phone: row.phone?.trim() || undefined,
      },
      {
        email: details.wantEmail && !row.email,
        phone: details.wantPhone && !row.phone,
      },
      onCost,
    );
    const paidEmail =
      found.email && found.emailOrigin?.kind === "althius"
        ? await charge("email", index, cost + lookupCost)
        : false;
    const paidPhone =
      !noCredits && found.phone && found.phoneOrigin?.kind === "althius"
        ? await charge("phone", index, cost + lookupCost)
        : false;
    const email =
      found.email && (found.emailOrigin?.kind !== "althius" || paidEmail) ? found.email : undefined;
    const phone =
      found.phone && (found.phoneOrigin?.kind !== "althius" || paidPhone) ? found.phone : undefined;
    if (!email && !phone) continue;

    const recorded = await attempt(() =>
      addContactToAccount(input.prisma, {
        spaceId: input.context.spaceId,
        accountId: account.id,
        name: row.name,
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        createdByBotId: input.botId,
        createdByUserId: input.context.userId,
        provenance: {
          ...(email
            ? {
                email: datumOrigin(
                  found.emailOrigin,
                  found.emailVerified ? "verified" : "probable",
                ),
              }
            : {}),
          ...(phone ? { phone: datumOrigin(found.phoneOrigin) } : {}),
        },
      }),
    );
    people.push({
      name: row.name,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      contactId: recorded?.id ?? row.id,
    });
    reported.push({
      profile: ALTHIUS,
      ...(email && found.emailOrigin ? { email: found.emailOrigin } : {}),
      ...(phone && found.phoneOrigin ? { phone: found.phoneOrigin } : {}),
    });
  }
  countFound(resolution, reported);

  return {
    people,
    found: people.length,
    notFound: todo.length - people.length,
    creditsSpent,
    ...(rows.length < contactIds.length
      ? { unknownContacts: contactIds.length - rows.length }
      : {}),
    ...(noCredits ? { noCredits: true } : {}),
    next: "The details found are already saved on those people. Tell the person in one sentence who now has an e-mail or a phone and who still has none.",
  };
}

/**
 * Finds the people of an account's buying committee from the sources the person chose: the platform's own lookups,
 * the connected apps, or both. Only details the platform found spend credits. Nothing is left for the model to
 * remember: each person found is recorded in the account as a suggestion, with where each detail came from.
 */
export async function findCommittee(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">;
  provider: EnrichmentProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  effectKey: string;
  args: Record<string, unknown>;
  connected?: Map<ConnectedCommitteeApp, ConnectedCommitteeSource> | undefined;
  /** Chosen apps whose connection was revoked or stopped working, told apart from apps never connected. */
  reconnect?: ConnectedCommitteeApp[] | undefined;
}) {
  const wanted = input.args.people === undefined ? DEFAULT_PEOPLE : Number(input.args.people);
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_PEOPLE) return { error: NO_PEOPLE };
  const account = await input.prisma.targetAccount.findFirst({
    where: {
      id: optionalText(input.args.accountId, 80) ?? "",
      spaceId: input.context.spaceId,
      archivedAt: null,
    },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
  });
  if (!account) return { error: "Account not found." };
  return { ...(await searchCommittee(input, account, wanted)), ...accountLink(account) };
}

/** Where the account opens in the app, so the answer can name the company as a link to it. */
export function accountLink(account: { id: string; name: string }) {
  const link = `/app/contas/${encodeURIComponent(account.id)}`;
  const label = account.name.replace(/[[\]\\]/g, "\\$&");
  return {
    account: { name: account.name, link },
    accountGuidance: `When you name the company in your answer, write it as the markdown link [${label}](${link}) so the person can open the account.`,
  };
}

async function searchCommittee(
  input: Parameters<typeof findCommittee>[0],
  account: { id: string; name: string; domain: string | null; legalIdentifier: string | null },
  wanted: number,
) {
  // The person may have switched the e-mail or the phone off for the platform's own search: only what is asked for is
  // looked up and paid for. Without `include`, both are.
  const include = Array.isArray(input.args.include)
    ? DETAILS.filter((detail) => (input.args.include as unknown[]).includes(detail))
    : [...DETAILS];
  const wantEmail = include.includes("email");
  const wantPhone = include.includes("phone");
  const resolution = resolveProviders(input);

  // People already in the account (the partners of the company, say) get their e-mail and phone looked up, instead of
  // new people being searched for.
  const contactIds = (Array.isArray(input.args.contactIds) ? input.args.contactIds : [])
    .map((id) => optionalText(id, 80))
    .filter((id): id is string => Boolean(id))
    .slice(0, MAX_PEOPLE);
  if (contactIds.length > 0) {
    return withExtras(
      await completeContacts(input, account, contactIds, { wantEmail, wantPhone }, resolution),
      resolution,
    );
  }

  // An area asked for as a whole ("comercial") becomes the titles of its family, the same taxonomy discovery uses.
  const roles = committeeRoleTitles(
    (Array.isArray(input.args.roles) ? input.args.roles : [])
      .map((role) => optionalText(role, 80))
      .filter((role): role is string => Boolean(role)),
    MAX_ROLES,
  );

  const profileSources = chosenSources("profiles", resolution);
  if (profileSources.length === 0) {
    return withExtras(
      {
        error: "No profile source chosen.",
        guidance:
          "No profile source chosen for this search. Do not search for new people with another source; tell the person what happened and ask what they want next.",
        people: [],
        found: 0,
        notFound: wanted,
        creditsSpent: 0,
      },
      resolution,
    );
  }

  const known = await input.prisma.targetContact.findMany({
    where: { accountId: account.id, spaceId: input.context.spaceId },
    select: { name: true, email: true, linkedinUrl: true },
  });
  const knownKeys = new Set(known.map(personKey));

  // The lookups run under the workspace's monthly cost ceiling when the provider can keep one.
  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const provider = input.provider.scoped?.({ organizationId }) ?? input.provider;

  let searchCost = 0;
  const lookup = {
    ...(account.domain ? { domain: account.domain } : {}),
    ...(account.name ? { company: account.name } : {}),
    roles,
    limit: wanted + known.length,
  };
  // Every chosen source looks at once: with "all", the apps no longer wait for the platform's search to end.
  const [candidatesResult, appResults] = await Promise.all([
    profileSources.some((origin) => origin.kind === "althius")
      ? findCommitteeCandidates({
          provider,
          account: { name: account.name, domain: account.domain, cnpj: account.legalIdentifier },
          roles,
          wanted,
          knownCount: known.length,
          onCost: (micros) => {
            searchCost += micros;
          },
        })
      : Promise.resolve<Awaited<ReturnType<typeof findCommitteeCandidates>>>({
          members: [],
          source: "none",
        }),
    Promise.all(
      profileSources.flatMap((origin) => {
        if (origin.kind === "althius") return [];
        const app = resolution.connected?.get(origin.app);
        if (!app) return [];
        return [attempt(() => app.people(lookup)).then((found) => ({ origin, found }))];
      }),
    ),
  ]);
  if (candidatesResult.failure) {
    getLogger().warn("committee_find lookup failed", {
      kind: candidatesResult.failure,
    });
  }

  const candidates: Candidate[] = candidatesResult.members.map((member) => ({
    member: {
      ...member,
      ...(member.email ? { email: anyEmail(member.email) ?? "" } : {}),
    },
    origin: ALTHIUS,
    ...(member.email ? { emailOrigin: ALTHIUS } : {}),
    ...(member.phone ? { phoneOrigin: ALTHIUS } : {}),
  }));

  for (const { origin, found } of appResults) {
    for (const member of found ?? []) {
      const email = anyEmail(member.email);
      candidates.push({
        member: { ...member, ...(email ? { email } : {}) },
        origin,
        ...(email ? { emailOrigin: origin } : {}),
        ...(member.phone ? { phoneOrigin: origin } : {}),
      });
    }
  }

  let discardedOtherCompany = 0;
  let discardedGeneric = 0;
  const valid = candidates.filter((candidate) => {
    if (isGenericContactName(candidate.member.fullName)) {
      discardedGeneric += 1;
      return false;
    }
    if (!memberMatchesAccount(candidate.member, account)) {
      discardedOtherCompany += 1;
      return false;
    }
    return true;
  });

  const fresh = mergeCandidates(valid)
    .filter(
      (candidate) =>
        !knownKeys.has(personKey({ ...candidate.member, name: candidate.member.fullName })),
    )
    .slice(0, wanted);

  const people: Array<{
    name: string;
    title?: string;
    linkedinUrl?: string;
    email?: string;
    phone?: string;
    /** The contact the person was recorded as in the account, where they wait to be accepted into the committee. */
    contactId?: string;
  }> = [];
  const reported: Array<{ profile: SourceOrigin; email?: SourceOrigin; phone?: SourceOrigin }> = [];
  let creditsSpent = 0;
  let noCredits = false;
  let costRecorded = false;

  const charge = async (kind: "profile" | "email" | "phone", index: number, micros: number) => {
    if (noCredits) return false;
    const credits = COMMITTEE_MEMBER_CREDITS[kind];
    const spent = await input.credits.spend({
      organizationId,
      credits,
      action: "enrich.committee_member",
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `spend:${input.effectKey}:${index}:${kind}`,
    });
    if (!spent.ok) {
      noCredits = true;
      return false;
    }
    creditsSpent += credits;
    if (spent.entryId && !costRecorded) {
      costRecorded = true;
      await input.credits.recordCost(spent.entryId, BigInt(micros));
    }
    return true;
  };

  const emailSources = chosenSources("emails", resolution);
  const phoneSources = chosenSources("phones", resolution);
  if (fresh.length > 0) {
    const BATCH_SIZE = 4;
    for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
      const batch = fresh.slice(i, i + BATCH_SIZE);
      const lookups = await Promise.all(
        batch.map(async (candidate, batchIdx) => {
          const index = i + batchIdx;
          let cost = index === 0 ? searchCost : 0;
          const onCost = (micros: number) => {
            cost += micros;
          };
          let domain = account.domain ?? candidate.member.companyDomain ?? undefined;
          if (!domain && account.name) {
            const comp = await attempt(async () =>
              provider.company({ name: account.name }, onCost),
            );
            if (comp?.domain) {
              domain = comp.domain;
            }
          }

          const lookupBase = {
            ...(candidate.member.linkedinUrl ? { linkedinUrl: candidate.member.linkedinUrl } : {}),
            fullName: candidate.member.fullName,
            ...(candidate.member.company ? { company: candidate.member.company } : {}),
            ...(domain ? { domain } : {}),
          };
          const canAsk = Boolean(candidate.member.linkedinUrl || domain);

          const details = await findDetails(
            provider,
            resolution.connected,
            { email: emailSources, phone: phoneSources },
            lookupBase,
            {
              email: anyEmail(candidate.member.email),
              phone: candidate.member.phone?.trim() || undefined,
              emailOrigin: candidate.emailOrigin,
              phoneOrigin: candidate.phoneOrigin,
            },
            { email: wantEmail && canAsk, phone: wantPhone && canAsk },
            onCost,
          );
          return { candidate, index, details, cost };
        }),
      );

      for (const item of lookups) {
        const { candidate, details } = item;
        const needsCredits =
          candidate.origin.kind === "althius" ||
          details.emailOrigin?.kind === "althius" ||
          details.phoneOrigin?.kind === "althius";
        if (noCredits && needsCredits) continue;
        if (!candidate.member.linkedinUrl && !details.email && !details.phone && needsCredits) {
          continue;
        }

        if (
          candidate.origin.kind === "althius" &&
          !(await charge("profile", item.index, item.cost))
        ) {
          continue;
        }
        const paidEmail =
          details.email && details.emailOrigin?.kind === "althius"
            ? await charge("email", item.index, item.cost)
            : false;
        const paidPhone =
          !noCredits && details.phone && details.phoneOrigin?.kind === "althius"
            ? await charge("phone", item.index, item.cost)
            : false;

        const email =
          details.email && (details.emailOrigin?.kind !== "althius" || paidEmail)
            ? details.email
            : undefined;
        const phone =
          details.phone && (details.phoneOrigin?.kind !== "althius" || paidPhone)
            ? details.phone
            : undefined;
        const classified = await classifyPersona({
          title: candidate.member.title,
        });
        // The people found are recorded here, not left for the model to remember to add: what was found is kept,
        // with where each detail came from and how sure it is, and waits for a person to accept it into the committee.
        const recorded = await attempt(() =>
          addContactToAccount(input.prisma, {
            spaceId: input.context.spaceId,
            accountId: account.id,
            name: candidate.member.fullName,
            ...(candidate.member.title ? { role: candidate.member.title } : {}),
            ...(email ? { email } : {}),
            ...(phone ? { phone } : {}),
            ...(candidate.member.linkedinUrl ? { linkedinUrl: candidate.member.linkedinUrl } : {}),
            committeeRole: classified.persona,
            committeeStatus: "suggested",
            createdByBotId: input.botId,
            createdByUserId: input.context.userId,
            provenance: {
              ...(email
                ? {
                    email: datumOrigin(
                      details.emailOrigin,
                      details.emailVerified ? "verified" : "probable",
                    ),
                  }
                : {}),
              ...(phone ? { phone: datumOrigin(details.phoneOrigin) } : {}),
              ...(candidate.member.linkedinUrl
                ? { linkedinUrl: datumOrigin(candidate.origin) }
                : {}),
            },
          }),
        );
        people.push({
          name: candidate.member.fullName,
          ...(candidate.member.title ? { title: candidate.member.title } : {}),
          ...(candidate.member.linkedinUrl ? { linkedinUrl: candidate.member.linkedinUrl } : {}),
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          persona: classified.persona,
          ...(recorded ? { contactId: recorded.id } : {}),
        });
        reported.push({
          profile: candidate.origin,
          ...(email && details.emailOrigin ? { email: details.emailOrigin } : {}),
          ...(phone && details.phoneOrigin ? { phone: details.phoneOrigin } : {}),
        });
      }
    }
  }
  countFound(resolution, reported);
  // The search hit its deadline: what was found by then is saved, and the answer says it may be incomplete.
  const partial =
    provider.outOfTime?.() || resolution.appsCut
      ? {
          partial: true,
          partialGuidance:
            "The search ran out of time: these are the people found so far, already saved to the account. Tell the person the list may be incomplete and that searching again can find more.",
        }
      : {};

  if (people.length === 0) {
    const targetSite = account.domain || account.name;
    // After the platform's own lookup, the company's own pages are the next place to look: its website and public
    // pages, never connected apps person by person.
    const webFallback = `Then, from the company's own website and public pages (${targetSite}), using web_fetch or web_search, you may look for its directors or leadership and record only the people those pages actually name with contact_add.`;
    const fallbackGuidance = `No decision-makers matched in the structured database. ${webFallback}`;
    if (candidatesResult.failure === "limit_reached") {
      return withExtras(
        {
          error: enrichmentBotError("limit_reached"),
          stop: true,
          reason: "out_of_balance",
          guidance: `Tell the person, in natural language, that the monthly limit for the product's own data lookups was reached, that it renews on the 1st of next month, and that nothing was charged. Do not name any supplier. ${webFallback}`,
        },
        resolution,
      );
    }
    if (candidatesResult.failure === "out_of_balance") {
      return withExtras(
        {
          error: enrichmentBotError("out_of_balance"),
          stop: true,
          reason: "out_of_balance",
          guidance: `Tell the person, in natural language, that the people search is paused on our side for now, that nothing was charged, and that it will work again once it is back. Do not try connected apps person by person to compensate, and do not name any supplier. ${webFallback}`,
        },
        resolution,
      );
    }
    if (candidatesResult.failure === "not_configured") {
      return withExtras(
        {
          error: enrichmentBotError("not_configured"),
          stop: true,
          reason: "not_configured",
          guidance: `Tell the person the people search is not set up yet. Do not try connected apps person by person to compensate, and do not name any supplier. ${webFallback}`,
        },
        resolution,
      );
    }
    return withExtras(
      {
        people: [],
        found: 0,
        notFound: wanted,
        discardedOtherCompany,
        discardedGeneric,
        reason: "no_match",
        creditsSpent: 0,
        fallbackGuidance,
        ...(candidatesResult.companyLinkedinUrl
          ? { companyLinkedinUrl: candidatesResult.companyLinkedinUrl }
          : {}),
        ...(candidatesResult.source && candidatesResult.source !== "none"
          ? { source: candidatesResult.source }
          : {}),
        ...(noCredits ? { noCredits: true } : {}),
        ...partial,
      },
      resolution,
    );
  }

  return withExtras(
    {
      people,
      found: people.length,
      notFound: wanted - people.length,
      discardedOtherCompany,
      discardedGeneric,
      creditsSpent,
      ...(candidatesResult.companyLinkedinUrl
        ? { companyLinkedinUrl: candidatesResult.companyLinkedinUrl }
        : {}),
      ...(candidatesResult.source && candidatesResult.source !== "none"
        ? { source: candidatesResult.source }
        : {}),
      ...(noCredits ? { noCredits: true } : {}),
      ...partial,
    },
    resolution,
  );
}
