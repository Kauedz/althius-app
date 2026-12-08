// Direct, per-workspace connections to Lusha and Tomba with the workspace's own API keys, kept encrypted in the vault.
// They take the place of the same app connected through Composio when both exist, and spend no platform credits.
import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";
import {
  type ConnectedCommitteeSource,
  preferMobilePhone,
  preferPersonalEmail,
} from "./committee-connected-providers.js";
import type { EnrichedMember } from "./enrichment.js";
import { rankByRoles } from "./kipflow-people.js";

export type WorkspaceDirectApp = "lusha" | "tomba";
export const WORKSPACE_DIRECT_COMMITTEE_APPS: readonly WorkspaceDirectApp[] = ["lusha", "tomba"];

export const LUSHA_BASE_URL = "https://api.lusha.com";
export const TOMBA_BASE_URL = "https://api.tomba.io";
const TIMEOUT_MS = 30_000;

const Stored = z.object({ token: z.string().min(1), secret: z.string().min(1).optional() });
export type WorkspaceDirectCredentials = z.infer<typeof Stored>;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

function recordId(app: WorkspaceDirectApp, spaceId: string): string {
  const clean = spaceId.trim();
  if (!clean) throw new Error("spaceId is required");
  return `workspace-direct-${app}:${clean}`;
}

function splitName(fullName: string): { first: string; last: string } {
  const parts = fullName.trim().split(/\s+/);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}

function headersFor(
  app: WorkspaceDirectApp,
  creds: WorkspaceDirectCredentials,
): Record<string, string> {
  return app === "lusha"
    ? { accept: "application/json", api_key: creds.token }
    : {
        accept: "application/json",
        "X-Tomba-Key": creds.token,
        "X-Tomba-Secret": creds.secret ?? "",
      };
}

/** A free call that only answers for keys the service accepts. */
const CHECK: Record<WorkspaceDirectApp, string> = {
  lusha: `${LUSHA_BASE_URL}/account/usage`,
  tomba: `${TOMBA_BASE_URL}/v1/me`,
};

/**
 * The workspace's own Lusha key, or Tomba key and secret. Checked with the service on save; never logged, returned,
 * or put in an error message.
 */
export class WorkspaceDirectKeys {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch } = {},
  ) {}

  async configured(app: WorkspaceDirectApp, spaceId: string): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: recordId(app, spaceId) },
        select: { id: true },
      }),
    );
  }

  async resolve(
    app: WorkspaceDirectApp,
    spaceId: string,
  ): Promise<WorkspaceDirectCredentials | undefined> {
    const id = recordId(app, spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({ where: { id } });
    if (!row) return undefined;
    return Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
  }

  async remove(app: WorkspaceDirectApp, spaceId: string): Promise<void> {
    await this.prisma.integrationProviderConfig.deleteMany({
      where: { id: recordId(app, spaceId) },
    });
  }

  async save(
    app: WorkspaceDirectApp,
    spaceId: string,
    input: { token: string; secret?: string | undefined },
    context: AdapterContext,
  ): Promise<void> {
    const id = recordId(app, spaceId);
    const creds: WorkspaceDirectCredentials = {
      token: input.token.trim(),
      ...(input.secret?.trim() ? { secret: input.secret.trim() } : {}),
    };
    if (!creds.token || (app === "tomba" && !creds.secret))
      throw new Error("Could not verify this key");
    try {
      const response = await (this.options.fetch ?? fetch)(CHECK[app], {
        headers: headersFor(app, creds),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error("rejected");
    } catch {
      throw new Error("Could not verify this key");
    }
    const stored = await this.secrets.put(JSON.stringify(creds), context, { recordId: id });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}

async function getJson(
  url: string,
  headers: Record<string, string>,
  fetcher: typeof fetch,
): Promise<unknown> {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // A miss (404) or a refusal is "not found here": the cascade moves on and nothing is charged.
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

// ---------------------------------------------------------------------------- Lusha

/** Lusha's person answer: `{ contact: { data: {...} } }` or the data itself. */
export function parseLushaPerson(body: unknown): {
  email?: string;
  phone?: string;
  linkedinUrl?: string;
} {
  let data: Json = isObject(body) ? body : {};
  if (isObject(data.contact)) data = data.contact;
  if (isObject(data.data)) data = data.data;
  const emails = list(data.emailAddresses ?? data.emails).map((row) => text(row.email));
  const phones = list(data.phoneNumbers ?? data.phones)
    // Mobile first: it reaches the person, not the switchboard.
    .sort((a, b) => Number(text(b.phoneType) === "mobile") - Number(text(a.phoneType) === "mobile"))
    .map((row) => text(row.number) ?? text(row.internationalNumber));
  const social = isObject(data.socialLinks) ? data.socialLinks : {};
  const email = preferPersonalEmail(emails);
  const phone = preferMobilePhone(phones);
  const linkedinUrl = text(social.linkedin) ?? text(data.linkedinUrl);
  return {
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(linkedinUrl ? { linkedinUrl } : {}),
  };
}

export function createWorkspaceLushaCommitteeSource(deps: {
  spaceId: string;
  keys: Pick<WorkspaceDirectKeys, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const person = async (lookup: {
    fullName: string;
    domain?: string;
    company?: string;
    linkedinUrl?: string;
  }) => {
    const creds = await deps.keys.resolve("lusha", deps.spaceId);
    if (!creds) return {};
    const { first, last } = splitName(lookup.fullName);
    const qs = new URLSearchParams();
    if (lookup.linkedinUrl) qs.set("linkedinUrl", lookup.linkedinUrl);
    else {
      if (first) qs.set("firstName", first);
      if (last) qs.set("lastName", last);
      if (lookup.domain) qs.set("companyDomain", lookup.domain);
      else if (lookup.company) qs.set("companyName", lookup.company);
    }
    const body = await getJson(
      `${LUSHA_BASE_URL}/v2/person?${qs}`,
      headersFor("lusha", creds),
      deps.fetcher ?? fetch,
    );
    return parseLushaPerson(body);
  };
  return {
    app: "lusha",
    // Lusha answers for a named person; finding who works there is left to the other sources.
    async people() {
      return [];
    },
    async workEmail(lookup) {
      return (await person(lookup)).email ?? null;
    },
    async phone(lookup) {
      return (await person(lookup)).phone ?? null;
    },
  };
}

// ---------------------------------------------------------------------------- Tomba

/** Tomba's domain search rows (`data.emails`) as committee members. */
export function parseTombaDomain(
  body: unknown,
  company: { name?: string; domain?: string },
): EnrichedMember[] {
  const data = isObject(body) && isObject(body.data) ? body.data : {};
  const members: EnrichedMember[] = [];
  for (const row of list(data.emails)) {
    const fullName =
      text(row.full_name) ??
      [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ").trim();
    if (!fullName) continue;
    const title = text(row.position);
    const email = text(row.email);
    const phone = text(row.phone_number);
    const linkedinUrl = text(row.linkedin);
    members.push({
      fullName,
      ...(title ? { title } : {}),
      ...(company.name ? { company: company.name } : {}),
      ...(company.domain ? { companyDomain: company.domain } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      ...(linkedinUrl ? { linkedinUrl } : {}),
    });
  }
  return members;
}

export function createWorkspaceTombaCommitteeSource(deps: {
  spaceId: string;
  keys: Pick<WorkspaceDirectKeys, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const fetcher = deps.fetcher ?? fetch;
  const call = async (path: string, params: Record<string, string | undefined>) => {
    const creds = await deps.keys.resolve("tomba", deps.spaceId);
    if (!creds) return null;
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value?.trim()) qs.set(key, value.trim());
    return getJson(`${TOMBA_BASE_URL}${path}?${qs}`, headersFor("tomba", creds), fetcher);
  };
  return {
    app: "tomba",
    async people(lookup) {
      if (!lookup.domain) return [];
      const body = await call("/v1/domain-search", {
        domain: lookup.domain,
        limit: String(Math.min(Math.max(10, lookup.limit), 50)),
      });
      const members = parseTombaDomain(body, {
        ...(lookup.company ? { name: lookup.company } : {}),
        domain: lookup.domain,
      });
      return rankByRoles(members, lookup.roles).slice(0, lookup.limit);
    },
    async workEmail(lookup) {
      if (!lookup.domain) return null;
      const { first, last } = splitName(lookup.fullName);
      const body = await call("/v1/email-finder", {
        domain: lookup.domain,
        first_name: first,
        last_name: last,
      });
      const data = isObject(body) && isObject(body.data) ? body.data : {};
      return text(data.email) ?? null;
    },
    async phone(lookup) {
      if (!lookup.email && !lookup.linkedinUrl) return null;
      const body = await call("/v1/phone-finder", {
        ...(lookup.email ? { email: lookup.email } : { linkedin: lookup.linkedinUrl }),
      });
      const data = isObject(body) && isObject(body.data) ? body.data : {};
      return text(data.intl_format) ?? text(data.phone_number) ?? text(data.local_format) ?? null;
    },
  };
}
