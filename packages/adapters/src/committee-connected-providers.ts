// The committee can also be enriched from the apps the workspace connected itself. Each app has its own Composio tools
// and its own answer shape; this is the only place that knows either. Nothing here spends product credits: a connected
// app runs on the person's own plan.
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorCall, ConnectorProvider } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import type { MailConnection } from "./composio-email-sender.js";
import type { EnrichedMember } from "./enrichment.js";

export type ConnectedCommitteeApp = "apollo" | "clay" | "hunter";

export const CONNECTED_COMMITTEE_APPS: readonly ConnectedCommitteeApp[] = [
  "apollo",
  "clay",
  "hunter",
];

/** A connected app that can answer one part of a committee request. */
export interface ConnectedCommitteeSource {
  app: ConnectedCommitteeApp;
  people(lookup: {
    domain?: string;
    company?: string;
    roles: string[];
    limit: number;
  }): Promise<EnrichedMember[]>;
  workEmail?(lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    linkedinUrl?: string;
  }): Promise<string | null>;
  phone?(lookup: {
    fullName: string;
    domain?: string;
    company?: string;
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
  const direct = text(row.name) ?? text(row.full_name);
  if (direct) return direct;
  const joined = [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ").trim();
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

const emailOf = (row: Json) =>
  preferPersonalEmail([
    text(row.email),
    text(row.work_email),
    text(row.value),
    text(row.personal_email),
    ...personalEmailsOf(row),
  ]);

const rowPhoneOf = (row: Json) =>
  preferMobilePhone([
    text(row.mobile_phone),
    text(row.phone_number),
    text(row.phone),
    text(row.sanitized_phone),
  ]);

const linkedinOf = (row: Json) => text(row.linkedin_url) ?? text(row.linkedin);

/** A personal phone (mobile) first, as the app marks it or as the number reads; a work number is the fallback. */
function workPhoneOf(person: Json): string | null {
  const personal = rowsOf(person, ["phone_numbers", "phones"]).find((entry) => {
    const kind = text(entry.type)?.toLowerCase();
    return kind === "mobile" || kind === "personal" || kind === "home";
  });
  const personalNumber = personal
    ? (text(personal.sanitized_number) ?? text(personal.number) ?? text(personal.phone))
    : undefined;
  if (personalNumber) return personalNumber;
  const listed = rowsOf(person, ["phone_numbers", "phones"]).map(
    (entry) => text(entry.sanitized_number) ?? text(entry.number) ?? text(entry.phone),
  );
  const mobile = [...listed, rowPhoneOf(person)].find((phone) => phone && isMobilePhone(phone));
  if (mobile) return mobile;
  const organization = record(person.organization ?? person.company);
  const direct = text(organization.phone);
  if (direct) return direct;
  for (const entry of rowsOf(person, ["phone_numbers", "phones"])) {
    const kind = text(entry.type)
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
        "other",
      ].includes(kind)
    )
      continue;
    const number = text(entry.number) ?? text(entry.phone) ?? text(entry.value);
    if (number) return number;
  }
  // No work number: a mobile or untyped one is kept as the fallback.
  for (const entry of rowsOf(person, ["phone_numbers", "phones"])) {
    const number =
      text(entry.sanitized_number) ?? text(entry.number) ?? text(entry.phone) ?? text(entry.value);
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
  return {
    fullName,
    ...((text(row.title) ?? text(row.job_title) ?? text(row.position))
      ? { title: text(row.title) ?? text(row.job_title) ?? text(row.position) }
      : {}),
    ...((text(organization.name) ?? text(row.company))
      ? { company: text(organization.name) ?? text(row.company) }
      : {}),
    ...((text(organization.domain) ?? text(row.company_domain))
      ? { companyDomain: text(organization.domain) ?? text(row.company_domain) }
      : {}),
    ...(linkedinOf(row) ? { linkedinUrl: linkedinOf(row) } : {}),
    ...(emailOf(row) ? { email: emailOf(row) } : {}),
    ...(rowPhoneOf(row) ? { phone: rowPhoneOf(row) } : {}),
  };
}

/** Hunter's `personal` search means a named person's work address, not a personal mail provider. */
function matchesRole(position: string, roles: string[]): boolean {
  const folded = fold(position);
  if (!folded) return false;
  return roles.some((role) => {
    const wanted = fold(role);
    return Boolean(wanted) && (folded.includes(wanted) || wanted.includes(folded));
  });
}

/** Builds the source of one app from the workspace's connection and a Composio executor. */
export function createComposioCommitteeSource(deps: {
  composio: Pick<ConnectorProvider, "execute">;
  spaceId: string;
  userId: string;
  connection: MailConnection;
}): ConnectedCommitteeSource | null {
  const app = deps.connection.provider as ConnectedCommitteeApp;
  if (!CONNECTED_COMMITTEE_APPS.includes(app)) return null;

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
      provider: { in: [...CONNECTED_COMMITTEE_APPS] },
      status: { in: ["connected", "revoked", "error"] },
    },
    select: { provider: true, status: true },
  });
  const working = new Set(
    rows.filter((row) => row.status === "connected").map((row) => row.provider),
  );
  return CONNECTED_COMMITTEE_APPS.filter(
    (app) => !working.has(app) && rows.some((row) => row.provider === app),
  );
}

/** The apps the workspace connected, one source per app; the run user's own connection wins. */
export async function connectedCommitteeSources(deps: {
  prisma: Pick<PrismaClient, "connection">;
  composio: Pick<ConnectorProvider, "execute"> | undefined;
  spaceId: string;
  preferUserId?: string;
}): Promise<Map<ConnectedCommitteeApp, ConnectedCommitteeSource>> {
  const sources = new Map<ConnectedCommitteeApp, ConnectedCommitteeSource>();
  const composio = deps.composio;
  if (!composio) return sources;
  const rows = await deps.prisma.connection.findMany({
    where: {
      spaceId: deps.spaceId,
      connectorId: "composio",
      provider: { in: [...CONNECTED_COMMITTEE_APPS] },
      status: "connected",
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
  });
  const byApp = new Map<ConnectedCommitteeApp, (typeof rows)[number]>();
  for (const row of rows) {
    const app = row.provider as ConnectedCommitteeApp;
    if (!CONNECTED_COMMITTEE_APPS.includes(app)) continue;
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
  return sources;
}
