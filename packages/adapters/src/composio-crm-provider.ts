// Reads a workspace's CRM through Composio: finds a company, reads its record and its notes, lists the companies. Each
// CRM has its own tools and its own shapes, so the translation to the product's words lives here and nowhere else.
// The tools and the fields were taken from Composio's published toolkit documentation; a CRM account of the person is
// what proves them, so a shape that is not what this expects reads as an empty answer and never as a guess.
import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  ConnectorCall,
  ConnectorProvider,
  CrmCompany,
  CrmNote,
  CrmPage,
  CrmProvider,
} from "@althius/adapter-kit";
import { CRM_APPS, crmLabel } from "./composio-crm.js";
import type { MailConnection } from "./composio-email-sender.js";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};
const record = (value: unknown): Json => (isObject(value) ? value : {});

/** What a CRM answer holds, whether Composio handed it over as text, wrapped, or as it is. */
export function unwrapCrmData(data: unknown): unknown {
  let current: unknown = data;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return current;
      }
      continue;
    }
    if (isObject(current) && "data" in current && ("successful" in current || "error" in current)) {
      current = current.data;
      continue;
    }
    if (isObject(current) && isObject(current.response_data)) {
      current = current.response_data;
      continue;
    }
    break;
  }
  return current;
}

/** The first list of records an answer carries, under the names CRMs give it. */
function recordsOf(data: unknown, keys: readonly string[]): Json[] {
  if (Array.isArray(data)) return data.filter(isObject);
  const body = record(data);
  for (const key of keys) {
    const found = body[key];
    if (Array.isArray(found)) return found.filter(isObject);
    if (isObject(found)) {
      const nested = recordsOf(found, keys);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

/** A note a CRM keeps as HTML, read down to its words. */
export function plainText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A CNPJ a record keeps in a field named for it, whatever the CRM calls the field. */
function cnpjIn(fields: Json): string | null {
  for (const [key, value] of Object.entries(fields)) {
    if (!/cnpj/i.test(key)) continue;
    const found = text(value);
    if (found && found.replace(/\D/g, "").length === 14) return found;
  }
  return null;
}

/** A CRM that says it has no such record, against one that failed for another reason. */
export class CrmUnavailable extends Error {}
/** The CRM answered that the record is not there. */
export class CrmMissing extends CrmUnavailable {}
const NOT_FOUND = /not.?found|does not exist|no such|\b404\b/i;

type Run = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

/** The words of one CRM: how to ask, and how to read what it answers. */
interface CrmDialect {
  find(run: Run, query: { domain?: string | null; name?: string | null }): Promise<CrmCompany[]>;
  get(run: Run, externalId: string): Promise<CrmCompany | null>;
  list(run: Run, page: { cursor?: string | null; limit: number }): Promise<CrmPage<CrmCompany>>;
  notes(
    run: Run,
    externalId: string,
    page: { cursor?: string | null; limit: number },
  ): Promise<CrmPage<CrmNote>>;
}

const HUBSPOT_PROPERTIES = ["name", "domain", "website", "industry", "lifecyclestage"];

function hubspotCompany(row: Json): CrmCompany | null {
  const id = text(row.id);
  const fields = record(row.properties);
  const name = text(fields.name);
  if (!id || !name) return null;
  return {
    externalId: id,
    name,
    website: text(fields.domain) ?? text(fields.website),
    cnpj: cnpjIn(fields),
    sector: text(fields.industry),
    stage: text(fields.lifecyclestage),
    url: null,
    ownerEmail: null,
  };
}

const hubspotNext = (data: unknown) => text(record(record(record(data).paging).next).after);

const hubspot: CrmDialect = {
  async find(run, { domain, name }) {
    const data = await run(
      "HUBSPOT_SEARCH_COMPANIES",
      domain
        ? {
            filterGroups: [
              { filters: [{ propertyName: "domain", operator: "EQ", value: domain }] },
            ],
            properties: HUBSPOT_PROPERTIES,
            limit: 10,
          }
        : { query: name ?? "", properties: HUBSPOT_PROPERTIES, limit: 10 },
    );
    return recordsOf(data, ["results"]).flatMap((row) => hubspotCompany(row) ?? []);
  },
  async get(run, externalId) {
    const data = await run("HUBSPOT_GET_COMPANY", {
      companyId: externalId,
      properties: HUBSPOT_PROPERTIES,
    });
    return hubspotCompany(record(data));
  },
  async list(run, { cursor, limit }) {
    const data = await run("HUBSPOT_LIST_COMPANIES", {
      limit,
      properties: HUBSPOT_PROPERTIES,
      ...(cursor ? { after: cursor } : {}),
    });
    return {
      items: recordsOf(data, ["results"]).flatMap((row) => hubspotCompany(row) ?? []),
      next: hubspotNext(data),
    };
  },
  async notes(run, externalId, { cursor, limit }) {
    const data = await run("HUBSPOT_SEARCH_CRM_OBJECTS_BY_CRITERIA", {
      objectType: "notes",
      filterGroups: [
        { filters: [{ propertyName: "associations.company", operator: "EQ", value: externalId }] },
      ],
      properties: ["hs_note_body", "hs_timestamp"],
      sorts: ["-hs_timestamp"],
      limit,
      ...(cursor ? { after: cursor } : {}),
    });
    return {
      items: recordsOf(data, ["results"]).flatMap((row) => {
        const id = text(row.id);
        const fields = record(row.properties);
        const body = text(fields.hs_note_body);
        if (!id || !body) return [];
        return [
          {
            externalId: id,
            body: plainText(body),
            authorName: null,
            occurredAt: text(fields.hs_timestamp) ?? new Date(0).toISOString(),
          },
        ];
      }),
      next: hubspotNext(data),
    };
  },
};

function pipedriveCompany(row: Json): CrmCompany | null {
  const id = text(row.id);
  const name = text(row.name);
  if (!id || !name) return null;
  const owner = record(row.owner_id);
  return {
    externalId: id,
    name,
    website: text(row.website) ?? text(row.domain),
    cnpj: cnpjIn(row),
    sector: null,
    stage: null,
    url: `https://app.pipedrive.com/organization/${id}`,
    ownerEmail: text(owner.email),
  };
}

function pipedriveNext(answer: unknown): string | null {
  const pagination = record(record(record(answer).additional_data).pagination);
  return pagination.more_items_in_collection === true ? text(pagination.next_start) : null;
}

/** Pipedrive answers a plain read as `{ data: [...] }` and a search as `{ data: { items: [{ item }] } }`. */
const pipedrive: CrmDialect = {
  async find(run, { domain, name }) {
    const term = domain ?? name ?? "";
    if (term.length < 2) return [];
    const data = await run("PIPEDRIVE_SEARCH_ORGANIZATIONS", { term, limit: 10 });
    return recordsOf(data, ["items"]).flatMap((entry) => {
      const company = pipedriveCompany(record(entry.item));
      return company ? [company] : [];
    });
  },
  async get(run, externalId) {
    const data = await run("PIPEDRIVE_GET_DETAILS_OF_AN_ORGANIZATION", { id: Number(externalId) });
    const row = record(data);
    return row.active_flag === false ? null : pipedriveCompany(row);
  },
  async list(run, { cursor, limit }) {
    const answer = await run("PIPEDRIVE_GET_ALL_ORGANIZATIONS", {
      limit,
      start: cursor ? Number(cursor) : 0,
    });
    return {
      items: recordsOf(answer, ["data"]).flatMap((row) => pipedriveCompany(row) ?? []),
      next: pipedriveNext(record(answer)),
    };
  },
  async notes(run, externalId, { cursor, limit }) {
    const answer = await run("PIPEDRIVE_GET_ALL_NOTES", {
      org_id: Number(externalId),
      limit,
      start: cursor ? Number(cursor) : 0,
      sort: "add_time DESC",
    });
    return {
      items: recordsOf(answer, ["data"]).flatMap((row) => {
        const id = text(row.id);
        const body = text(row.content);
        if (!id || !body) return [];
        return [
          {
            externalId: id,
            body: plainText(body),
            authorName: text(record(row.user).name),
            occurredAt: text(row.add_time) ?? new Date(0).toISOString(),
          },
        ];
      }),
      next: pipedriveNext(record(answer)),
    };
  },
};

/** A value inside a SOQL string: a quote or a backslash would end it early. */
const soql = (value: string) => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

function salesforceCompany(row: Json): CrmCompany | null {
  const id = text(row.Id);
  const name = text(row.Name);
  if (!id || !name) return null;
  return {
    externalId: id,
    name,
    website: text(row.Website),
    cnpj: cnpjIn(row),
    sector: text(row.Industry),
    stage: text(row.Type),
    url: null,
    ownerEmail: null,
  };
}

const SALESFORCE_FIELDS = "Id, Name, Website, Industry, Type";

const salesforce: CrmDialect = {
  async find(run, { domain, name }) {
    const where = domain ? `Website LIKE '%${soql(domain)}%'` : `Name LIKE '%${soql(name ?? "")}%'`;
    const data = await run("SALESFORCE_RUN_SOQL_QUERY", {
      query: `SELECT ${SALESFORCE_FIELDS} FROM Account WHERE ${where} LIMIT 10`,
    });
    return recordsOf(data, ["records"]).flatMap((row) => salesforceCompany(row) ?? []);
  },
  async get(run, externalId) {
    const data = await run("SALESFORCE_RUN_SOQL_QUERY", {
      query: `SELECT ${SALESFORCE_FIELDS} FROM Account WHERE Id = '${soql(externalId)}' LIMIT 1`,
    });
    const row = recordsOf(data, ["records"])[0];
    return row ? salesforceCompany(row) : null;
  },
  async list(run, { cursor, limit }) {
    // Keyset on the id: a page is the companies after the last one of the page before.
    const after = cursor ? `WHERE Id > '${soql(cursor)}' ` : "";
    const data = await run("SALESFORCE_RUN_SOQL_QUERY", {
      query: `SELECT ${SALESFORCE_FIELDS} FROM Account ${after}ORDER BY Id LIMIT ${limit}`,
    });
    const items = recordsOf(data, ["records"]).flatMap((row) => salesforceCompany(row) ?? []);
    return { items, next: items.length === limit ? (items.at(-1)?.externalId ?? null) : null };
  },
  async notes(run, externalId, { cursor, limit }) {
    const offset = cursor ? Number(cursor) : 0;
    const data = await run("SALESFORCE_RUN_SOQL_QUERY", {
      query: `SELECT Id, Title, Body, CreatedDate, CreatedBy.Name FROM Note WHERE ParentId = '${soql(externalId)}' ORDER BY CreatedDate DESC LIMIT ${limit} OFFSET ${offset}`,
    });
    const rows = recordsOf(data, ["records"]);
    return {
      items: rows.flatMap((row) => {
        const id = text(row.Id);
        const body = [text(row.Title), text(row.Body)].filter(Boolean).join("\n");
        if (!id || !body) return [];
        return [
          {
            externalId: id,
            body: plainText(body),
            authorName: text(record(row.CreatedBy).Name),
            occurredAt: text(row.CreatedDate) ?? new Date(0).toISOString(),
          },
        ];
      }),
      next: rows.length === limit ? String(offset + limit) : null,
    };
  },
};

const DIALECTS: Record<string, CrmDialect> = { hubspot, pipedrive, salesforce };

/** The CRMs a workspace can read from: the ones accounts can be sent to. */
export const READABLE_CRMS = Object.keys(CRM_APPS).filter((app) => app in DIALECTS);

/**
 * Reads one connected CRM through Composio. A call that fails throws, and only a company asked for by its id that the
 * CRM says is not there reads as gone: a CRM that is down is never taken as a company that left it.
 */
export function createComposioCrmProvider(deps: {
  composio: Pick<ConnectorProvider, "execute">;
  spaceId: string;
  userId: string;
  connection: MailConnection;
}): CrmProvider | null {
  const dialect = DIALECTS[deps.connection.provider];
  if (!dialect) return null;
  const run: Run = async (tool, args) => {
    const context: AdapterContext = {
      operationId: "crm.read",
      traceId: "crm.read",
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
        const message = event.message;
        if (NOT_FOUND.test(message)) throw new CrmMissing(message);
        throw new CrmUnavailable(message || "The CRM did not answer.");
      }
      if (event.type === "result") return unwrapCrmData((event as { data?: unknown }).data);
    }
    throw new CrmUnavailable("The CRM did not answer.");
  };
  return {
    provider: deps.connection.provider,
    label: crmLabel(deps.connection.provider),
    find: (query) => dialect.find(run, query).catch(rethrow),
    get: (externalId) =>
      dialect.get(run, externalId).catch((error) => {
        if (error instanceof CrmMissing) return null;
        return rethrow(error);
      }),
    list: (page) => dialect.list(run, page).catch(rethrow),
    notes: (externalId, page) => dialect.notes(run, externalId, page).catch(rethrow),
  };
}

function rethrow(error: unknown): never {
  throw error instanceof CrmUnavailable
    ? error
    : new CrmUnavailable(error instanceof Error ? error.message : "The CRM did not answer.");
}
