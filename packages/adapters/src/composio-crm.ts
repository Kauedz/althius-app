// Puts an account into the workspace's CRM, connected in Composio like any other app. Each CRM has its own tool for
// creating a company, so the app decides what to call; nothing else here knows which CRM it is.
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { MailConnection } from "./composio-email-sender.js";

/** What a CRM is told about an account. */
export type CrmAccount = {
  name: string;
  domain: string | null;
  segment: string | null;
  address: string | null;
};

type CrmApp = {
  label: string;
  tool: string;
  args(account: CrmAccount): Record<string, unknown>;
};

const clean = (args: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(args).filter(([, value]) => value !== null && value !== ""));

/** The CRMs accounts can be sent to, by Composio app. Others connected in the workspace are not offered. */
export const CRM_APPS: Record<string, CrmApp> = {
  hubspot: {
    label: "HubSpot",
    tool: "HUBSPOT_CREATE_COMPANY",
    args: (account) => clean({ name: account.name, domain: account.domain }),
  },
  pipedrive: {
    label: "Pipedrive",
    tool: "PIPEDRIVE_ADD_AN_ORGANIZATION",
    args: (account) => clean({ name: account.name, address: account.address }),
  },
  salesforce: {
    label: "Salesforce",
    tool: "SALESFORCE_CREATE_ACCOUNT",
    args: (account) =>
      clean({
        name: account.name,
        website: account.domain ? `https://${account.domain}` : null,
        industry: account.segment,
      }),
  },
};

export const crmLabel = (provider: string) => CRM_APPS[provider]?.label ?? provider;

/** The id of the record a CRM's answer to a create names, wherever the CRM put it. */
function createdId(data: unknown, depth = 0): string | null {
  if (depth > 3 || data === null || data === undefined) return null;
  if (typeof data === "string") {
    try {
      return createdId(JSON.parse(data), depth + 1);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || Array.isArray(data)) return null;
  const body = data as Record<string, unknown>;
  for (const key of ["id", "Id", "company_id", "companyId"]) {
    const value = body[key];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number") return String(value);
  }
  for (const key of ["data", "response_data", "details"]) {
    const found = createdId(body[key], depth + 1);
    if (found) return found;
  }
  return null;
}

/** Sends one account; resolves with whether the CRM took it. A failure of the call is a refusal, never a throw. */
export async function sendAccountToCrm(
  deps: Parameters<typeof createCompanyInCrm>[0],
): Promise<boolean> {
  return (await createCompanyInCrm(deps)).ok;
}

/** Sends one account and says which record the CRM made for it, when the CRM said. */
export async function createCompanyInCrm(deps: {
  composio: Pick<ConnectorProvider, "execute">;
  spaceId: string;
  userId: string;
  connection: MailConnection;
  account: CrmAccount;
}): Promise<{ ok: boolean; externalId: string | null }> {
  const refused = { ok: false, externalId: null };
  const app = CRM_APPS[deps.connection.provider];
  if (!app) return refused;
  const context: AdapterContext = {
    operationId: "crm.send",
    traceId: "crm.send",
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
  try {
    for await (const event of deps.composio.execute(
      { tool: app.tool, args: app.args(deps.account), executionId: randomUUID() },
      context,
    )) {
      if (event.type === "error") return refused;
      if (event.type === "result") {
        return { ok: true, externalId: createdId((event as { data?: unknown }).data) };
      }
    }
    return refused;
  } catch {
    return refused;
  }
}
