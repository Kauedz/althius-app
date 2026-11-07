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

/** Sends one account; resolves with whether the CRM took it. A failure of the call is a refusal, never a throw. */
export async function sendAccountToCrm(deps: {
  composio: Pick<ConnectorProvider, "execute">;
  spaceId: string;
  userId: string;
  connection: MailConnection;
  account: CrmAccount;
}): Promise<boolean> {
  const app = CRM_APPS[deps.connection.provider];
  if (!app) return false;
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
      if (event.type === "error") return false;
      if (event.type === "result") return true;
    }
    return false;
  } catch {
    return false;
  }
}
