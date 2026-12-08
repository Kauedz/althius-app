import type { ConnectorTool, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import {
  WorkspaceDrivaSettings,
  WorkspaceKipflowSettings,
  WorkspaceSpeedioSettings,
} from "./workspace-br-committee-connectors.js";
import { WorkspaceDirectKeys } from "./workspace-direct-committee-connectors.js";
import { WorkspaceTregSettings } from "./workspace-treg-connector.js";

/**
 * The data providers a client connects with its own API key. The bot can say which are connected and disconnect one;
 * a key is only ever typed by the person in the connector store, never in the chat. Copied in spirit from OpenBot's
 * list_api_keys / remove_api_key; saving opens the settings with open_app_view.
 */
export const PROVIDER_KEY_APPS = ["treg", "kipflow", "speedio", "driva", "lusha", "tomba"] as const;
export type ProviderKeyApp = (typeof PROVIDER_KEY_APPS)[number];

export const PROVIDER_KEY_TOOLS: ConnectorTool[] = [
  {
    name: "provider_keys_list",
    description:
      "Which data providers the space connected with its own API key (Treg, Kipflow, Speedio, Driva, Lusha, Tomba). Never shows a key. To connect one, open the settings with open_app_view view settings, section integrations: the person types the key there, never in the chat.",
    inputSchema: { type: "object", properties: {} },
    readOnly: true,
  },
  {
    name: "provider_key_remove",
    description:
      "Disconnect a data provider's API key from the space. Searches stop using that provider until a key is saved again. The person confirms it on a card.",
    inputSchema: {
      type: "object",
      properties: { provider: { type: "string", enum: [...PROVIDER_KEY_APPS] } },
      required: ["provider"],
    },
  },
];

type KeyDb = Pick<PrismaClient, "integrationProviderConfig">;

interface KeyStore {
  configured(spaceId: string): Promise<boolean>;
  remove(spaceId: string): Promise<void>;
}

function storeFor(db: KeyDb, secrets: SecretStore, app: ProviderKeyApp): KeyStore {
  if (app === "treg") return new WorkspaceTregSettings(db, secrets);
  if (app === "kipflow") return new WorkspaceKipflowSettings(db, secrets);
  if (app === "speedio") return new WorkspaceSpeedioSettings(db, secrets);
  if (app === "driva") return new WorkspaceDrivaSettings(db, secrets);
  const direct = new WorkspaceDirectKeys(db, secrets);
  return {
    configured: (spaceId) => direct.configured(app, spaceId),
    remove: (spaceId) => direct.remove(app, spaceId),
  };
}

const isApp = (value: unknown): value is ProviderKeyApp =>
  typeof value === "string" && (PROVIDER_KEY_APPS as readonly string[]).includes(value);

export async function providerKeysList(
  db: KeyDb,
  secrets: SecretStore | undefined,
  spaceId: string,
) {
  if (!secrets) return { error: "Provider keys are not available here." };
  const providers = await Promise.all(
    PROVIDER_KEY_APPS.map(async (provider) => ({
      provider,
      connected: await storeFor(db, secrets, provider)
        .configured(spaceId)
        .catch(() => false),
    })),
  );
  return { providers };
}

export async function providerKeyRemove(
  db: KeyDb,
  secrets: SecretStore | undefined,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!secrets) return { error: "Provider keys are not available here." };
  if (!isApp(args.provider)) {
    return { error: `provider must be one of: ${PROVIDER_KEY_APPS.join(", ")}.` };
  }
  const store = storeFor(db, secrets, args.provider);
  if (!(await store.configured(spaceId))) {
    return { removed: false, note: "No key was connected for this provider." };
  }
  await store.remove(spaceId);
  return { removed: true, provider: args.provider };
}
