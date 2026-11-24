import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import { normalizeCnpj } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";
import {
  type ConnectedCommitteeSource,
  preferMobilePhone,
  preferPersonalEmail,
} from "./committee-connected-providers.js";
import type { EnrichedMember } from "./enrichment.js";
import { EnrichmentCallError } from "./enrichment.js";
import { kipflowCall } from "./kipflow-client.js";
import { KipflowPeopleSource, rankByRoles } from "./kipflow-people.js";

export const SPEEDIO_BASE_URL = "https://api-get-leads.speedio.com.br";
export const DRIVA_HUNTER_BASE_URL = "https://api.hunter.driva.io";

const TIMEOUT_MS = 30_000;
const KIPFLOW_CHECK_PATH = "/v2/companies/00000000000000";
const KIPFLOW_DELIVERABLE = ["ENTREGAVEL", "ARRISCADO"] as const;

const StoredToken = z.object({ token: z.string().min(1) });
const StoredBasic = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function requireSpaceId(spaceId: string): string {
  const clean = spaceId.trim();
  if (!clean) throw new Error("spaceId is required");
  return clean;
}

function recordId(prefix: "kipflow" | "speedio" | "driva", spaceId: string): string {
  return `workspace-${prefix}:${requireSpaceId(spaceId)}`;
}

function linkedinSlugOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const match = /linkedin\.com\/in\/([^/?#]+)/i.exec(url);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

function stringList(value: unknown, keys: readonly string[]): string[] {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) {
      out.push(entry.trim());
    } else if (isObject(entry)) {
      for (const key of keys) {
        const found = text(entry[key]);
        if (found) {
          out.push(found);
          break;
        }
      }
    }
  }
  return out;
}

function extractName(row: Json): string | undefined {
  const direct =
    text(row.full_name) ??
    text(row.fullName) ??
    text(row.name) ??
    text(row.nome) ??
    text(row.nome_completo);
  if (direct) return direct;
  const joined = [
    text(row.first_name) ?? text(row.firstName) ?? text(row.primeiro_nome),
    text(row.last_name) ?? text(row.lastName) ?? text(row.sobrenome),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  return joined || undefined;
}

function extractEmail(row: Json): string | undefined {
  return preferPersonalEmail([
    text(row.email),
    text(row.work_email),
    text(row.personal_email),
    text(row.email_corporativo),
    text(row.email_pessoal),
    ...stringList(row.emails, ["email", "address", "endereco", "value"]),
  ]);
}

function extractPhone(row: Json): string | undefined {
  return preferMobilePhone([
    text(row.mobile_phone),
    text(row.cellphone),
    text(row.whatsapp),
    text(row.celular),
    text(row.phone),
    text(row.phone_number),
    text(row.telefone),
    ...stringList(row.phones, ["number", "phone", "internationalNumber", "numero", "value"]),
    ...stringList(row.telefones, ["numero", "telefone", "number", "phone", "value"]),
  ]);
}

function extractLinkedin(row: Json): string | undefined {
  return (
    text(row.linkedin_url) ?? text(row.linkedinUrl) ?? text(row.linkedin) ?? text(row.url_linkedin)
  );
}

function extractTitle(row: Json): string | undefined {
  return (
    text(row.job_title) ??
    text(row.jobTitle) ??
    text(row.title) ??
    text(row.cargo) ??
    text(row.role) ??
    text(row.qualificacao) ??
    text(row.position)
  );
}

// ============================================================================
// 1. Kipflow BYOK (https://api.kipflow.io — Header: X-API-Key)
// ============================================================================

/**
 * Workspace-scoped Kipflow API key store (G28 item 3).
 * Isolated by `spaceId` and encrypted via `SecretStore`. Uses the workspace's own Kipflow API key
 * (`X-API-Key` against `https://api.kipflow.io`) with zero Althius platform credit billing.
 */
export class WorkspaceKipflowSettings {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch } = {},
  ) {}

  async configured(spaceId: string): Promise<boolean> {
    const id = recordId("kipflow", spaceId);
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id },
        select: { id: true },
      }),
    );
  }

  async resolve(spaceId: string): Promise<{ token: string } | undefined> {
    const id = recordId("kipflow", spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({ where: { id } });
    if (!row) return undefined;
    return StoredToken.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
  }

  async remove(spaceId: string): Promise<void> {
    const id = recordId("kipflow", spaceId);
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id } });
  }

  async save(spaceId: string, input: { token: string }, context: AdapterContext): Promise<void> {
    const id = recordId("kipflow", spaceId);
    const token = input.token.trim();
    if (!token) throw new Error("Could not verify this key");
    let accepted = false;
    try {
      await kipflowCall({
        token,
        path: KIPFLOW_CHECK_PATH,
        ...(this.options.fetch ? { fetcher: this.options.fetch } : {}),
      });
      accepted = true;
    } catch (error) {
      accepted =
        error instanceof EnrichmentCallError &&
        error.kind !== "not_configured" &&
        error.status !== undefined &&
        error.status < 500 &&
        error.status !== 429;
    }
    if (!accepted) throw new Error("Could not verify this key");
    const stored = await this.secrets.put(JSON.stringify({ token }), context, { recordId: id });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}

/**
 * ConnectedCommitteeSource backed by the workspace's own Kipflow API key.
 * Reuses Kipflow's official `/v2/companies/*`, `/v2/social/people/search`, and
 * `/v2/contacts/people/by-social-id/:profile/emails` endpoints via `X-API-Key`.
 */
export function createWorkspaceKipflowCommitteeSource(deps: {
  spaceId: string;
  settings: Pick<WorkspaceKipflowSettings, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const tokenOf = async () => (await deps.settings.resolve(deps.spaceId))?.token;
  const source = new KipflowPeopleSource({
    token: tokenOf,
    ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
  });

  return {
    app: "kipflow",
    async people(lookup) {
      return source.people({
        ...(lookup.domain ? { domain: lookup.domain } : {}),
        ...(lookup.company ? { company: lookup.company } : {}),
        ...(lookup.cnpj ? { cnpj: lookup.cnpj } : {}),
        roles: lookup.roles,
        limit: lookup.limit,
      });
    },
    async workEmail(lookup) {
      const token = await tokenOf();
      if (!token) return null;
      const slug = linkedinSlugOf(lookup.linkedinUrl);
      if (!slug) return null;
      const data = await kipflowCall({
        token,
        path: `/v2/contacts/people/by-social-id/${encodeURIComponent(slug)}/emails`,
        ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
      });
      const list = Array.isArray(isObject(data) ? data.emails : undefined)
        ? ((data as Json).emails as unknown[])
        : [];
      const rows = list.filter(isObject);
      for (const status of KIPFLOW_DELIVERABLE) {
        const hit = rows.find((item) => text(item.validation_status)?.toUpperCase() === status);
        const address = text(hit?.address);
        if (address) return address;
      }
      return null;
    },
  };
}

// ============================================================================
// 2. Speedio BYOK (https://api-get-leads.speedio.com.br — HTTP Basic Auth)
// ============================================================================

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

/**
 * Workspace-scoped Speedio API credentials store (G28 item 3).
 * Uses Speedio's documented HTTP Basic Auth (`username:password`) against
 * `https://api-get-leads.speedio.com.br/search_enriched_leads/cnpj`, encrypted and isolated by `spaceId`.
 */
export class WorkspaceSpeedioSettings {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch; baseUrl?: string } = {},
  ) {}

  private get baseUrl(): string {
    return (this.options.baseUrl ?? SPEEDIO_BASE_URL).replace(/\/+$/, "");
  }

  async configured(spaceId: string): Promise<boolean> {
    const id = recordId("speedio", spaceId);
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id },
        select: { id: true },
      }),
    );
  }

  async resolve(
    spaceId: string,
  ): Promise<{ baseUrl: string; username: string; password: string } | undefined> {
    const id = recordId("speedio", spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({ where: { id } });
    if (!row) return undefined;
    const { username, password } = StoredBasic.parse(
      JSON.parse(await this.secrets.load(row.ciphertext, id)),
    );
    return { baseUrl: this.baseUrl, username, password };
  }

  async remove(spaceId: string): Promise<void> {
    const id = recordId("speedio", spaceId);
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id } });
  }

  async save(
    spaceId: string,
    input: { username: string; password: string },
    context: AdapterContext,
  ): Promise<void> {
    const id = recordId("speedio", spaceId);
    const username = input.username.trim();
    const password = input.password.trim();
    if (!username || !password) throw new Error("Could not verify these credentials");
    try {
      const url = `${this.baseUrl}/search_enriched_leads/cnpj?cnpjs=${encodeURIComponent(JSON.stringify(["00000000000000"]))}`;
      const response = await (this.options.fetch ?? fetch)(url, {
        headers: {
          accept: "application/json",
          authorization: basicAuthHeader(username, password),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Reject unauthorized/forbidden/rate-limited/server-error responses; 2xx/400/404 confirm valid Basic Auth.
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        throw new Error("rejected");
      }
    } catch {
      throw new Error("Could not verify these credentials");
    }
    const stored = await this.secrets.put(JSON.stringify({ username, password }), context, {
      recordId: id,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}

function parseSpeedioMembers(
  payload: unknown,
  fallbackCompany: { name?: string; domain?: string },
): EnrichedMember[] {
  const companies: Json[] = [];
  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (isObject(item)) companies.push(item);
    }
  } else if (isObject(payload)) {
    const nested = payload.data ?? payload.leads ?? payload.results ?? payload.companies;
    if (Array.isArray(nested)) {
      for (const item of nested) {
        if (isObject(item)) companies.push(item);
      }
    } else {
      companies.push(payload);
    }
  }

  const members: EnrichedMember[] = [];
  const seen = new Set<string>();
  const contactKeys = [
    "contatos",
    "contacts",
    "decisores",
    "decision_makers",
    "socios",
    "partners",
    "people",
    "qsa",
  ] as const;

  for (const company of companies) {
    const companyName =
      text(company.nome_fantasia) ??
      text(company.razao_social) ??
      text(company.name) ??
      fallbackCompany.name;
    const rawDomain = text(company.dominio) ?? text(company.domain) ?? text(company.site);
    const companyDomain = rawDomain
      ? rawDomain.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
      : fallbackCompany.domain;

    for (const key of contactKeys) {
      const list = company[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isObject(item)) continue;
        const fullName = extractName(item);
        if (!fullName) continue;
        const dedupeKey = fold(fullName);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const title = extractTitle(item);
        const email = extractEmail(item);
        const phone = extractPhone(item);
        const linkedinUrl = extractLinkedin(item);
        members.push({
          fullName,
          ...(title ? { title } : {}),
          ...(companyName ? { company: companyName } : {}),
          ...(companyDomain ? { companyDomain } : {}),
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          ...(linkedinUrl ? { linkedinUrl } : {}),
        });
      }
    }
  }
  return members;
}

/**
 * ConnectedCommitteeSource backed by the workspace's own Speedio API account.
 * Queries `GET /search_enriched_leads/cnpj?cnpjs=["<cnpj>"]` with HTTP Basic Auth.
 */
export function createWorkspaceSpeedioCommitteeSource(deps: {
  spaceId: string;
  settings: Pick<WorkspaceSpeedioSettings, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const byCnpjCache = new Map<string, EnrichedMember[]>();

  const fetchByCnpj = async (
    rawCnpj: string | undefined,
    fallback: { name?: string; domain?: string },
  ): Promise<EnrichedMember[]> => {
    const cnpj = rawCnpj ? normalizeCnpj(rawCnpj) : null;
    if (!cnpj) return [];
    const cached = byCnpjCache.get(cnpj);
    if (cached) return cached;
    const creds = await deps.settings.resolve(deps.spaceId);
    if (!creds) return [];
    const url = `${creds.baseUrl}/search_enriched_leads/cnpj?cnpjs=${encodeURIComponent(JSON.stringify([cnpj]))}`;
    const response = await (deps.fetcher ?? fetch)(url, {
      headers: {
        accept: "application/json",
        authorization: basicAuthHeader(creds.username, creds.password),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body = await response.json().catch(() => null);
    const members = parseSpeedioMembers(body, fallback);
    byCnpjCache.set(cnpj, members);
    return members;
  };

  return {
    app: "speedio",
    async people(lookup) {
      const members = await fetchByCnpj(lookup.cnpj, {
        ...(lookup.company ? { name: lookup.company } : {}),
        ...(lookup.domain ? { domain: lookup.domain } : {}),
      });
      return rankByRoles(members, lookup.roles).slice(0, lookup.limit);
    },
    async workEmail(lookup) {
      const members = await fetchByCnpj(lookup.cnpj, {
        ...(lookup.company ? { name: lookup.company } : {}),
        ...(lookup.domain ? { domain: lookup.domain } : {}),
      });
      const wanted = fold(lookup.fullName);
      const hit = members.find((m) => fold(m.fullName) === wanted && m.email);
      return hit?.email ?? null;
    },
    async phone(lookup) {
      const members = await fetchByCnpj(lookup.cnpj, {
        ...(lookup.company ? { name: lookup.company } : {}),
        ...(lookup.domain ? { domain: lookup.domain } : {}),
      });
      const wanted = fold(lookup.fullName);
      const hit = members.find((m) => fold(m.fullName) === wanted && m.phone);
      return hit?.phone ?? null;
    },
  };
}

// ============================================================================
// 3. Driva.io Hunter BYOK (https://api.hunter.driva.io — Bearer Token)
// ============================================================================

/**
 * Workspace-scoped Driva.io Hunter API key store (G28 item 3).
 * Uses `Authorization: Bearer <token>` against `https://api.hunter.driva.io/api/v1/contacts`,
 * encrypted and isolated by `spaceId`.
 */
export class WorkspaceDrivaSettings {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch; baseUrl?: string } = {},
  ) {}

  private get baseUrl(): string {
    return (this.options.baseUrl ?? DRIVA_HUNTER_BASE_URL).replace(/\/+$/, "");
  }

  async configured(spaceId: string): Promise<boolean> {
    const id = recordId("driva", spaceId);
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id },
        select: { id: true },
      }),
    );
  }

  async resolve(spaceId: string): Promise<{ baseUrl: string; token: string } | undefined> {
    const id = recordId("driva", spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({ where: { id } });
    if (!row) return undefined;
    const { token } = StoredToken.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
    return { baseUrl: this.baseUrl, token };
  }

  async remove(spaceId: string): Promise<void> {
    const id = recordId("driva", spaceId);
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id } });
  }

  async save(spaceId: string, input: { token: string }, context: AdapterContext): Promise<void> {
    const id = recordId("driva", spaceId);
    const token = input.token.trim();
    if (!token) throw new Error("Could not verify this key");
    try {
      const response = await (this.options.fetch ?? fetch)(
        `${this.baseUrl}/api/v1/contacts?limit=1`,
        {
          headers: {
            accept: "application/json",
            authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new Error("rejected");
    } catch {
      throw new Error("Could not verify this key");
    }
    const stored = await this.secrets.put(JSON.stringify({ token }), context, { recordId: id });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}

function parseDrivaMembers(
  payload: unknown,
  fallbackCompany: { name?: string; domain?: string },
): EnrichedMember[] {
  let rows: unknown[] = [];
  if (Array.isArray(payload)) {
    rows = payload;
  } else if (isObject(payload)) {
    const nested = payload.data ?? payload.contacts ?? payload.results ?? payload.items;
    if (Array.isArray(nested)) {
      rows = nested;
    } else if (isObject(nested)) {
      const inner = nested.contacts ?? nested.results ?? nested.items ?? nested.data;
      if (Array.isArray(inner)) rows = inner;
    }
  }

  const members: EnrichedMember[] = [];
  for (const raw of rows) {
    if (!isObject(raw)) continue;
    const fullName = extractName(raw);
    if (!fullName) continue;
    const companyObj = isObject(raw.company) ? raw.company : undefined;
    const companyName =
      text(companyObj?.name) ??
      text(raw.company_name) ??
      text(raw.companyName) ??
      (typeof raw.company === "string" ? text(raw.company) : undefined) ??
      fallbackCompany.name;
    const companyDomain =
      text(companyObj?.domain) ??
      text(raw.company_domain) ??
      text(raw.companyDomain) ??
      text(raw.domain) ??
      fallbackCompany.domain;
    const title = extractTitle(raw);
    const email = extractEmail(raw);
    const phone = extractPhone(raw);
    const linkedinUrl = extractLinkedin(raw);
    members.push({
      fullName,
      ...(title ? { title } : {}),
      ...(companyName ? { company: companyName } : {}),
      ...(companyDomain ? { companyDomain } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      ...(linkedinUrl ? { linkedinUrl } : {}),
    });
  }
  return members;
}

/**
 * ConnectedCommitteeSource backed by the workspace's own Driva.io Hunter API token.
 * Queries `GET /api/v1/contacts` with `Authorization: Bearer <token>`.
 */
export function createWorkspaceDrivaCommitteeSource(deps: {
  spaceId: string;
  settings: Pick<WorkspaceDrivaSettings, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const queryContacts = async (
    params: Record<string, string | undefined>,
    fallback: { name?: string; domain?: string },
  ): Promise<EnrichedMember[]> => {
    const creds = await deps.settings.resolve(deps.spaceId);
    if (!creds) return [];
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value?.trim()) qs.set(key, value.trim());
    }
    const url = `${creds.baseUrl}/api/v1/contacts${qs.size > 0 ? `?${qs}` : ""}`;
    const response = await (deps.fetcher ?? fetch)(url, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${creds.token}`,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body = await response.json().catch(() => null);
    return parseDrivaMembers(body, fallback);
  };

  return {
    app: "driva",
    async people(lookup) {
      const cnpj = lookup.cnpj ? (normalizeCnpj(lookup.cnpj) ?? undefined) : undefined;
      if (!lookup.domain && !lookup.company && !cnpj) return [];
      const members = await queryContacts(
        {
          ...(lookup.domain ? { domain: lookup.domain } : {}),
          ...(lookup.company ? { company: lookup.company } : {}),
          ...(cnpj ? { cnpj } : {}),
          limit: String(Math.min(Math.max(1, lookup.limit), 25)),
        },
        {
          ...(lookup.company ? { name: lookup.company } : {}),
          ...(lookup.domain ? { domain: lookup.domain } : {}),
        },
      );
      return rankByRoles(members, lookup.roles).slice(0, lookup.limit);
    },
    async workEmail(lookup) {
      const members = await queryContacts(
        {
          search: lookup.fullName,
          ...(lookup.domain ? { domain: lookup.domain } : {}),
          ...(lookup.company ? { company: lookup.company } : {}),
          limit: "5",
        },
        {
          ...(lookup.company ? { name: lookup.company } : {}),
          ...(lookup.domain ? { domain: lookup.domain } : {}),
        },
      );
      const wanted = fold(lookup.fullName);
      const hit = members.find((m) => fold(m.fullName) === wanted && m.email);
      return hit?.email ?? null;
    },
    async phone(lookup) {
      const members = await queryContacts(
        {
          search: lookup.fullName,
          ...(lookup.domain ? { domain: lookup.domain } : {}),
          ...(lookup.company ? { company: lookup.company } : {}),
          limit: "5",
        },
        {
          ...(lookup.company ? { name: lookup.company } : {}),
          ...(lookup.domain ? { domain: lookup.domain } : {}),
        },
      );
      const wanted = fold(lookup.fullName);
      const hit = members.find((m) => fold(m.fullName) === wanted && m.phone);
      return hit?.phone ?? null;
    },
  };
}
