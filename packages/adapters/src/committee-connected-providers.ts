// The committee is enriched exclusively from the providers the workspace connected itself (G28). Each Composio app
// has its own tools and answer shape, and BYOK providers (Treg.to, Kipflow, Speedio, Driva.io) connect via the
// workspace's own API credentials. Nothing here spends platform product credits: every connected provider runs on
// the user's own account and plan.
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorCall, ConnectorProvider } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import {
  type CommitteeKeyApp,
  rejectedCommitteeKeys,
  setCommitteeKeyRejected,
  watchKeyRejections,
} from "./committee-key-health.js";
import type { MailConnection } from "./composio-email-sender.js";
import type { EnrichedMember } from "./enrichment.js";
import {
  createWorkspaceDrivaCommitteeSource,
  createWorkspaceKipflowCommitteeSource,
  createWorkspaceSpeedioCommitteeSource,
  type WorkspaceDrivaSettings,
  type WorkspaceKipflowSettings,
  type WorkspaceSpeedioSettings,
} from "./workspace-br-committee-connectors.js";
import {
  createWorkspaceLushaCommitteeSource,
  createWorkspaceTombaCommitteeSource,
  type WorkspaceDirectKeys,
} from "./workspace-direct-committee-connectors.js";
import {
  createWorkspaceTregCommitteeSource,
  type WorkspaceTregSettings,
} from "./workspace-treg-connector.js";

export type ComposioCommitteeApp = "apollo" | "clay" | "hunter" | "lusha" | "tomba";
export type WorkspaceByokCommitteeApp = "treg" | "kipflow" | "speedio" | "driva";
export type ConnectedCommitteeApp = ComposioCommitteeApp | WorkspaceByokCommitteeApp;

export const COMPOSIO_COMMITTEE_APPS: readonly ComposioCommitteeApp[] = [
  "apollo",
  "clay",
  "hunter",
  "lusha",
  "tomba",
];

export const WORKSPACE_BYOK_COMMITTEE_APPS: readonly WorkspaceByokCommitteeApp[] = [
  "treg",
  "kipflow",
  "speedio",
  "driva",
];

export const CONNECTED_COMMITTEE_APPS: readonly ConnectedCommitteeApp[] = [
  ...COMPOSIO_COMMITTEE_APPS,
  ...WORKSPACE_BYOK_COMMITTEE_APPS,
];

/** A connected app that can answer one part of a committee request. */
export interface ConnectedCommitteeSource {
  app: ConnectedCommitteeApp;
  people(lookup: {
    domain?: string;
    company?: string;
    cnpj?: string;
    roles: string[];
    limit: number;
  }): Promise<EnrichedMember[]>;
  workEmail?(lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    cnpj?: string;
    linkedinUrl?: string;
  }): Promise<string | null>;
  phone?(lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    cnpj?: string;
    linkedinUrl?: string;
    email?: string;
  }): Promise<string | null>;
}

/** A call through one connected app failed. Callers treat it as a miss, never as a reason to stop the search. */
export class ConnectedProviderError extends Error {
  readonly app: ConnectedCommitteeApp;
  constructor(app: ConnectedCommitteeApp, message: string) {
    super(message);
    this.name = "ConnectedProviderError";
    this.app = app;
  }
}

type Json = Record<string, unknown>;

const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.br",
  "outlook.com",
  "outlook.com.br",
  "live.com",
  "live.com.br",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "bol.com.br",
  "bol.com",
  "uol.com.br",
  "terra.com.br",
  "ig.com.br",
  "globo.com",
  "globomail.com",
  "r7.com",
  "oi.com.br",
  "zipmail.com.br",
  "pop.com.br",
  "superig.com.br",
  "ibest.com.br",
  "folha.com.br",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "mail.com",
]);

/** Whether an address is at a free mail provider, so personal, whatever the app calls it. */
export function isPersonalEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const host = email
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .replace(/\.+$/, "");
  return PERSONAL_EMAIL_DOMAINS.has(host);
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const record = (value: unknown): Json => (isObject(value) ? value : {});
const clean = (args: Json): Json =>
  Object.fromEntries(
    Object.entries(args).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** What an app answer holds, whether Composio handed it over as text, wrapped, or as it is. */
function unwrapData(value: unknown): unknown {
  let current = value;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return current;
      }
      continue;
    }
    if (isObject(current) && isObject(current.response_data)) {
      current = current.response_data;
      continue;
    }
    if (isObject(current) && "data" in current && current.data != null) {
      current = current.data;
      continue;
    }
    break;
  }
  return current;
}

/** The first list an answer carries under any of the names an app gives its rows. */
function rowsOf(data: unknown, keys: readonly string[]): Json[] {
  const rows: Json[] = [];
  const seen = new Set<unknown>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 4 || !isObject(value)) return;
    for (const key of keys) {
      const found = value[key];
      if (Array.isArray(found)) {
        for (const row of found) {
          if (isObject(row) && !seen.has(row)) {
            seen.add(row);
            rows.push(row);
          }
        }
      }
    }
    for (const nested of Object.values(value)) {
      if (isObject(nested)) walk(nested, depth + 1);
    }
  };
  walk(data, 0);
  return rows;
}

function personOf(data: unknown): Json {
  const body = record(data);
  return record(body.person ?? body.contact ?? body);
}

const nameOf = (row: Json): string | undefined => {
  const direct = text(row.name) ?? text(row.full_name) ?? text(row.fullName);
  if (direct) return direct;
  const joined = [
    text(row.first_name) ?? text(row.firstName),
    text(row.last_name) ?? text(row.lastName),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  return joined || undefined;
};

/** The first personal address of the candidates, or the first professional one when there is no personal one. */
export function preferPersonalEmail(candidates: Array<string | undefined>): string | undefined {
  const found = candidates.filter((value): value is string => Boolean(value?.includes("@")));
  return found.find((email) => isPersonalEmail(email)) ?? found[0];
}

/** Whether a number is a Brazilian mobile: area code, then 9 and eight digits, with or without +55. */
export function isMobilePhone(phone: string): boolean {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("55")) digits = digits.slice(2);
  return digits.length === 11 && digits[2] === "9";
}

/** The first mobile number of the candidates, or the first other one when there is no mobile. */
export function preferMobilePhone(candidates: Array<string | undefined>): string | undefined {
  const found = candidates.filter((value): value is string => Boolean(value?.trim()));
  return found.find((phone) => isMobilePhone(phone)) ?? found[0];
}

const personalEmailsOf = (row: Json): string[] =>
  (Array.isArray(row.personal_emails) ? row.personal_emails : []).flatMap(
    (value) => text(value) ?? [],
  );

const emailAddressesOf = (row: Json): string[] =>
  (Array.isArray(row.emailAddresses) ? row.emailAddresses : []).flatMap((entry) => {
    if (typeof entry === "string") return text(entry) ?? [];
    if (isObject(entry)) return text(entry.email) ?? text(entry.address) ?? [];
    return [];
  });

const emailOf = (row: Json) =>
  preferPersonalEmail([
    text(row.email),
    text(row.work_email),
    text(row.value),
    text(row.personal_email),
    ...personalEmailsOf(row),
    ...emailAddressesOf(row),
  ]);

const rowPhoneOf = (row: Json) =>
  preferMobilePhone([
    text(row.mobile_phone),
    text(row.phone_number),
    text(row.phone),
    text(row.sanitized_phone),
    ...(Array.isArray(row.phoneNumbers)
      ? row.phoneNumbers.flatMap((entry) => {
          if (typeof entry === "string") return text(entry) ?? [];
          if (isObject(entry)) {
            return text(entry.internationalNumber) ?? text(entry.number) ?? text(entry.phone) ?? [];
          }
          return [];
        })
      : []),
  ]);

const linkedinOf = (row: Json) =>
  text(row.linkedin_url) ?? text(row.linkedin) ?? text(row.linkedinUrl);

/** A personal phone (mobile) first, as the app marks it or as the number reads; a work number is the fallback. */
function workPhoneOf(person: Json): string | null {
  const phoneRows = rowsOf(person, ["phone_numbers", "phoneNumbers", "phones"]);
  const personal = phoneRows.find((entry) => {
    const kind = text(entry.type ?? entry.phoneType)?.toLowerCase();
    return kind === "mobile" || kind === "personal" || kind === "home";
  });
  const personalNumber = personal
    ? (text(personal.sanitized_number) ??
      text(personal.internationalNumber) ??
      text(personal.number) ??
      text(personal.phone))
    : undefined;
  if (personalNumber) return personalNumber;
  const listed = phoneRows.map(
    (entry) =>
      text(entry.sanitized_number) ??
      text(entry.internationalNumber) ??
      text(entry.number) ??
      text(entry.phone),
  );
  const mobile = [...listed, rowPhoneOf(person)].find((phone) => phone && isMobilePhone(phone));
  if (mobile) return mobile;
  const organization = record(person.organization ?? person.company);
  const direct = text(organization.phone);
  if (direct) return direct;
  for (const entry of phoneRows) {
    const kind = text(entry.type ?? entry.phoneType)
      ?.toLowerCase()
      .replace(/[\s-]+/g, "_");
    if (
      !kind ||
      ![
        "work",
        "work_hq",
        "work_hq_or_mobile",
        "office",
        "business",
        "corporate",
        "company",
        "hq",
        "direct",
        "other",
      ].includes(kind)
    )
      continue;
    const number =
      text(entry.internationalNumber) ??
      text(entry.number) ??
      text(entry.phone) ??
      text(entry.value);
    if (number) return number;
  }
  // No work number: a mobile or untyped one is kept as the fallback.
  for (const entry of phoneRows) {
    const number =
      text(entry.sanitized_number) ??
      text(entry.internationalNumber) ??
      text(entry.number) ??
      text(entry.phone) ??
      text(entry.value);
    if (number) return number;
  }
  return rowPhoneOf(person) ?? null;
}

/** The Clay query in one place, so a change to its syntax does not have to be made twice. */
export function buildClayPeopleQuery(lookup: {
  domain?: string;
  company?: string;
  roles: string[];
}): string {
  const quote = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const filters: string[] = [];
  if (lookup.domain) filters.push(`company_domain = ${quote(lookup.domain)}`);
  else if (lookup.company) filters.push(`company_name = ${quote(lookup.company)}`);
  if (lookup.roles.length > 0) {
    filters.push(`job_title in (${lookup.roles.map(quote).join(", ")})`);
  }
  return filters.length > 0 ? `people where ${filters.join(" and ")}` : "people";
}

function memberFrom(row: Json): EnrichedMember | undefined {
  const fullName = nameOf(row);
  if (!fullName) return undefined;
  const organization = record(row.organization ?? row.company);
  const title = text(row.title) ?? text(row.job_title) ?? text(row.jobTitle) ?? text(row.position);
  const company = text(organization.name) ?? text(row.companyName) ?? text(row.company);
  const companyDomain =
    text(organization.domain) ?? text(row.company_domain) ?? text(row.companyDomain);
  return {
    fullName,
    ...(title ? { title } : {}),
    ...(company ? { company } : {}),
    ...(companyDomain ? { companyDomain } : {}),
    ...(linkedinOf(row) ? { linkedinUrl: linkedinOf(row) } : {}),
    ...(emailOf(row) ? { email: emailOf(row) } : {}),
    ...(rowPhoneOf(row) ? { phone: rowPhoneOf(row) } : {}),
  };
}

function splitFullName(fullName: string): { firstName: string; lastName?: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] ?? fullName.trim() };
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** Hunter/Tomba's `personal` search means a named person's work address, not a personal mail provider. */
function matchesRole(position: string, roles: string[]): boolean {
  const folded = fold(position);
  if (!folded) return false;
  return roles.some((role) => {
    const wanted = fold(role);
    return Boolean(wanted) && (folded.includes(wanted) || wanted.includes(folded));
  });
}

/** Builds the source of one Composio app from the workspace's connection and a Composio executor. */
export function createComposioCommitteeSource(deps: {
  composio: Pick<ConnectorProvider, "execute">;
  spaceId: string;
  userId: string;
  connection: MailConnection;
}): ConnectedCommitteeSource | null {
  const app = deps.connection.provider as ComposioCommitteeApp;
  if (!COMPOSIO_COMMITTEE_APPS.includes(app)) return null;

  const run = async (tool: string, args: Json): Promise<unknown> => {
    const context: AdapterContext = {
      operationId: "committee.enrich",
      traceId: "committee.enrich",
      spaceId: deps.spaceId,
      userId: deps.userId,
      signal: AbortSignal.timeout(30_000),
      connectedConnections: [
        {
          id: deps.connection.id,
          connectorId: "composio",
          externalId: deps.connection.provider,
          displayName: deps.connection.displayName,
          ...(deps.connection.providerRef ? { providerRef: deps.connection.providerRef } : {}),
        },
      ],
      connectedProviders: [deps.connection.provider],
    };
    const call: ConnectorCall = { tool, args, executionId: randomUUID() };
    for await (const event of deps.composio.execute(call, context)) {
      if (event.type === "error") {
        throw new ConnectedProviderError(app, event.message || "The connected app did not answer.");
      }
      if (event.type === "result") return unwrapData(event.data);
    }
    throw new ConnectedProviderError(app, "The connected app did not answer.");
  };

  const apolloEnrichments = new Map<string, Promise<Json>>();
  const apolloEnrich = (lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    linkedinUrl?: string;
  }): Promise<Json> => {
    const key = [lookup.fullName, lookup.linkedinUrl, lookup.domain].join("|").toLowerCase();
    let pending = apolloEnrichments.get(key);
    if (!pending) {
      pending = run(
        "APOLLO_PEOPLE_ENRICHMENT",
        clean({
          name: lookup.fullName,
          domain: lookup.domain,
          linkedin_url: lookup.linkedinUrl,
          organization_name: lookup.company,
          reveal_personal_emails: true,
        }),
      ).then(personOf);
      apolloEnrichments.set(key, pending);
    }
    return pending;
  };

  const hunterRows = new Map<string, Json>();
  const hunterSearch = async (domain: string, limit = 10): Promise<Json[]> => {
    const data = await run("HUNTER_DOMAIN_SEARCH", {
      domain,
      limit: Math.min(limit, 10),
      type: "personal",
    });
    const rows = rowsOf(data, ["emails", "people", "contacts"]);
    for (const row of rows) {
      const name = nameOf(row);
      if (name) hunterRows.set(fold(name), row);
    }
    return rows;
  };

  const lushaEnrichments = new Map<string, Promise<Json>>();
  const lushaEnrich = (lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    linkedinUrl?: string;
  }): Promise<Json> => {
    const key = [lookup.fullName, lookup.linkedinUrl, lookup.domain].join("|").toLowerCase();
    let pending = lushaEnrichments.get(key);
    if (!pending) {
      const { firstName, lastName } = splitFullName(lookup.fullName);
      pending = run(
        "LUSHA_ENRICH_CONTACTS",
        clean({
          first_name: firstName,
          last_name: lastName,
          company_domain: lookup.domain,
          company_name: lookup.company,
          linkedin_url: lookup.linkedinUrl,
        }),
      ).then((data) => {
        const rows = rowsOf(data, ["contacts", "results", "people"]);
        return rows[0] ?? personOf(data);
      });
      lushaEnrichments.set(key, pending);
    }
    return pending;
  };

  const tombaRows = new Map<string, Json>();
  const tombaSearch = async (domain: string, limit = 10): Promise<Json[]> => {
    const data = await run("TOMBA_DOMAIN_SEARCH", {
      domain,
      limit: Math.min(limit, 10),
      type: "personal",
    });
    const rows = rowsOf(data, ["emails", "people", "contacts"]);
    for (const row of rows) {
      const name = nameOf(row);
      if (name) tombaRows.set(fold(name), row);
    }
    return rows;
  };

  if (app === "apollo") {
    return {
      app,
      async people(lookup) {
        const data = await run(
          "APOLLO_PEOPLE_SEARCH",
          clean({
            ...(lookup.domain
              ? { q_organization_domains: [lookup.domain] }
              : { q_keywords: lookup.company ?? "" }),
            person_titles: lookup.roles,
            per_page: lookup.limit,
            page: 1,
          }),
        );
        return rowsOf(data, ["people", "contacts"])
          .flatMap((row) => memberFrom(row) ?? [])
          .slice(0, lookup.limit);
      },
      async workEmail(lookup) {
        return emailOf(await apolloEnrich(lookup)) ?? null;
      },
      async phone(lookup) {
        return (await workPhoneOf(await apolloEnrich(lookup))) ?? null;
      },
    };
  }

  if (app === "hunter") {
    return {
      app,
      async people(lookup) {
        if (!lookup.domain) return [];
        const rows = await hunterSearch(lookup.domain, lookup.limit);
        const members = rows.flatMap((row) => memberFrom(row) ?? []);
        const preferred = members.filter((member) => matchesRole(member.title ?? "", lookup.roles));
        const rest = members.filter((member) => !preferred.includes(member));
        return [...preferred, ...rest].slice(0, lookup.limit);
      },
      async workEmail(lookup) {
        const data = await run(
          "HUNTER_EMAIL_FINDER",
          clean({ domain: lookup.domain, full_name: lookup.fullName }),
        );
        return text(record(data).email) ?? null;
      },
      async phone(lookup) {
        const key = fold(lookup.fullName);
        if (!hunterRows.has(key) && lookup.domain)
          await hunterSearch(lookup.domain).catch(() => []);
        const row = hunterRows.get(key);
        return (row && text(row.phone_number)) || null;
      },
    };
  }

  if (app === "lusha") {
    return {
      app,
      async people(lookup) {
        const data = await run(
          "LUSHA_SEARCH_CONTACTS",
          clean({
            ...(lookup.domain ? { company_domains: [lookup.domain] } : {}),
            ...(lookup.company ? { company_names: [lookup.company] } : {}),
            ...(lookup.roles.length > 0 ? { job_titles: lookup.roles } : {}),
            limit: Math.min(lookup.limit, 10),
          }),
        );
        return rowsOf(data, ["contacts", "people", "results"])
          .flatMap((row) => memberFrom(row) ?? [])
          .slice(0, lookup.limit);
      },
      async workEmail(lookup) {
        return emailOf(await lushaEnrich(lookup)) ?? null;
      },
      async phone(lookup) {
        return workPhoneOf(await lushaEnrich(lookup));
      },
    };
  }

  if (app === "tomba") {
    return {
      app,
      async people(lookup) {
        if (!lookup.domain) return [];
        const rows = await tombaSearch(lookup.domain, lookup.limit);
        const members = rows.flatMap((row) => memberFrom(row) ?? []);
        const preferred = members.filter((member) => matchesRole(member.title ?? "", lookup.roles));
        const rest = members.filter((member) => !preferred.includes(member));
        return [...preferred, ...rest].slice(0, lookup.limit);
      },
      async workEmail(lookup) {
        const data = await run(
          "TOMBA_EMAIL_FINDER",
          clean({ domain: lookup.domain, full_name: lookup.fullName }),
        );
        return emailOf(record(data)) ?? null;
      },
      async phone(lookup) {
        const key = fold(lookup.fullName);
        if (!tombaRows.has(key) && lookup.domain) await tombaSearch(lookup.domain).catch(() => []);
        const cached = tombaRows.get(key);
        const cachedPhone = cached ? rowPhoneOf(cached) : undefined;
        if (cachedPhone) return cachedPhone;
        if (!lookup.email && !lookup.domain && !lookup.linkedinUrl) return null;
        const data = await run(
          "TOMBA_FIND_PHONE_NUMBERS",
          clean({
            email: lookup.email,
            domain: lookup.domain,
            linkedin: lookup.linkedinUrl,
          }),
        );
        return workPhoneOf(personOf(data));
      },
    };
  }

  return {
    app,
    async people(lookup) {
      const data = await run("CLAY_SEARCH_PEOPLE_OR_COMPANIES", {
        limit: Math.min(lookup.limit, 10),
        query: buildClayPeopleQuery(lookup),
      });
      return rowsOf(data, ["results", "records", "people"])
        .flatMap((row) => memberFrom(row) ?? [])
        .slice(0, lookup.limit);
    },
    async workEmail() {
      return null;
    },
    async phone() {
      return null;
    },
  };
}

/**
 * The committee apps whose connection in the space was revoked or stopped working: they need reconnecting, not
 * connecting. An app that also has a working connection is not listed.
 */
export async function committeeAppsToReconnect(deps: {
  prisma: Pick<PrismaClient, "connection">;
  spaceId: string;
}): Promise<ConnectedCommitteeApp[]> {
  const rows = await deps.prisma.connection.findMany({
    where: {
      spaceId: deps.spaceId,
      connectorId: "composio",
      provider: { in: [...COMPOSIO_COMMITTEE_APPS] },
      status: { in: ["connected", "revoked", "error"] },
    },
    select: { provider: true, status: true },
  });
  const working = new Set(
    rows.filter((row) => row.status === "connected").map((row) => row.provider),
  );
  return COMPOSIO_COMMITTEE_APPS.filter(
    (app) => !working.has(app) && rows.some((row) => row.provider === app),
  );
}

/** The committee providers whose saved key the service turned away: they need connecting again, not connecting. */
export async function committeeKeysToReconnect(deps: {
  prisma: Partial<Pick<PrismaClient, "integrationProviderConfig" | "space">>;
  spaceId: string;
}): Promise<ConnectedCommitteeApp[]> {
  if (!deps.prisma.integrationProviderConfig) return [];
  const rejected = await rejectedCommitteeKeys(
    {
      integrationProviderConfig: deps.prisma.integrationProviderConfig,
      ...(deps.prisma.space ? { space: deps.prisma.space } : {}),
    },
    deps.spaceId,
  );
  return [...rejected];
}

/**
 * The providers the workspace connected (Composio apps + workspace BYOK API keys for Treg.to, Kipflow, Speedio,
 * Driva.io), one source per app.
 */
export async function connectedCommitteeSources(deps: {
  prisma: Pick<PrismaClient, "connection"> &
    Partial<Pick<PrismaClient, "integrationProviderConfig" | "space">>;
  composio: Pick<ConnectorProvider, "execute"> | undefined;
  spaceId: string;
  preferUserId?: string;
  workspaceTreg?: Pick<WorkspaceTregSettings, "configured" | "resolve"> | undefined;
  workspaceKipflow?: Pick<WorkspaceKipflowSettings, "configured" | "resolve"> | undefined;
  workspaceSpeedio?: Pick<WorkspaceSpeedioSettings, "configured" | "resolve"> | undefined;
  workspaceDriva?: Pick<WorkspaceDrivaSettings, "configured" | "resolve"> | undefined;
  /** The workspace's own Lusha / Tomba keys: they take the place of the same app through Composio. */
  workspaceDirect?: Pick<WorkspaceDirectKeys, "configured" | "resolve"> | undefined;
  fetcher?: typeof fetch;
}): Promise<Map<ConnectedCommitteeApp, ConnectedCommitteeSource>> {
  const sources = new Map<ConnectedCommitteeApp, ConnectedCommitteeSource>();
  const composio = deps.composio;
  // A key the service turned away is left out until it is saved again, and its calls note it when it happens.
  const health = deps.prisma.integrationProviderConfig
    ? {
        integrationProviderConfig: deps.prisma.integrationProviderConfig,
        ...(deps.prisma.space ? { space: deps.prisma.space } : {}),
      }
    : undefined;
  const rejected = health
    ? await rejectedCommitteeKeys(health, deps.spaceId).catch(() => new Set<CommitteeKeyApp>())
    : new Set<CommitteeKeyApp>();
  const watched = (app: CommitteeKeyApp) =>
    health
      ? watchKeyRejections(deps.fetcher, () => {
          void setCommitteeKeyRejected(health, app, deps.spaceId, true).catch(() => undefined);
        })
      : deps.fetcher;
  if (composio) {
    const rows = await deps.prisma.connection.findMany({
      where: {
        spaceId: deps.spaceId,
        connectorId: "composio",
        provider: { in: [...COMPOSIO_COMMITTEE_APPS] },
        status: "connected",
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
    });
    const byApp = new Map<ComposioCommitteeApp, (typeof rows)[number]>();
    for (const row of rows) {
      const app = row.provider as ComposioCommitteeApp;
      if (!COMPOSIO_COMMITTEE_APPS.includes(app)) continue;
      const current = byApp.get(app);
      if (
        !current ||
        (deps.preferUserId &&
          row.userId === deps.preferUserId &&
          current.userId !== deps.preferUserId)
      ) {
        byApp.set(app, row);
      }
    }
    for (const [app, row] of byApp) {
      const source = createComposioCommitteeSource({
        composio,
        spaceId: deps.spaceId,
        userId: row.userId,
        connection: {
          id: row.id,
          provider: row.provider,
          displayName: row.displayName,
          providerRef: row.providerRef,
        },
      });
      if (source) sources.set(app, source);
    }
  }
  if (
    deps.workspaceTreg &&
    !rejected.has("treg") &&
    (await deps.workspaceTreg.configured(deps.spaceId))
  ) {
    sources.set(
      "treg",
      createWorkspaceTregCommitteeSource({
        spaceId: deps.spaceId,
        settings: deps.workspaceTreg,
        ...(watched("treg") ? { fetcher: watched("treg") } : {}),
      }),
    );
  }
  if (
    deps.workspaceKipflow &&
    !rejected.has("kipflow") &&
    (await deps.workspaceKipflow.configured(deps.spaceId))
  ) {
    sources.set(
      "kipflow",
      createWorkspaceKipflowCommitteeSource({
        spaceId: deps.spaceId,
        settings: deps.workspaceKipflow,
        ...(watched("kipflow") ? { fetcher: watched("kipflow") } : {}),
      }),
    );
  }
  if (
    deps.workspaceSpeedio &&
    !rejected.has("speedio") &&
    (await deps.workspaceSpeedio.configured(deps.spaceId))
  ) {
    sources.set(
      "speedio",
      createWorkspaceSpeedioCommitteeSource({
        spaceId: deps.spaceId,
        settings: deps.workspaceSpeedio,
        ...(watched("speedio") ? { fetcher: watched("speedio") } : {}),
      }),
    );
  }
  if (deps.workspaceDriva && (await deps.workspaceDriva.configured(deps.spaceId))) {
    sources.set(
      "driva",
      createWorkspaceDrivaCommitteeSource({
        spaceId: deps.spaceId,
        settings: deps.workspaceDriva,
        ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
      }),
    );
  }
  const direct = deps.workspaceDirect;
  if (
    direct &&
    !rejected.has("lusha") &&
    (await direct.configured("lusha", deps.spaceId).catch(() => false))
  ) {
    sources.set(
      "lusha",
      createWorkspaceLushaCommitteeSource({
        spaceId: deps.spaceId,
        keys: direct,
        ...(watched("lusha") ? { fetcher: watched("lusha") } : {}),
      }),
    );
  }
  if (
    direct &&
    !rejected.has("tomba") &&
    (await direct.configured("tomba", deps.spaceId).catch(() => false))
  ) {
    sources.set(
      "tomba",
      createWorkspaceTombaCommitteeSource({
        spaceId: deps.spaceId,
        keys: direct,
        ...(watched("tomba") ? { fetcher: watched("tomba") } : {}),
      }),
    );
  }
  return sources;
}
