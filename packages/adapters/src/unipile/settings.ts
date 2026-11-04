import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";
import type { UnipileBridge } from "./bridge.js";
import { createUnipileBridge } from "./bridge.js";
import { createUnipileClient } from "./client.js";

/** The standard Unipile v2 address; the single platform account lives behind it. */
export const UNIPILE_BASE_URL = "https://api.unipile.com";

const PROVIDER_ID = "unipile";
const RECORD_ID = `integration-provider:${PROVIDER_ID}`;

const StoredCredentials = z.object({
  apiKey: z.string().min(1),
  webhookSecret: z.string().min(1),
});
export type UnipileCredentials = z.infer<typeof StoredCredentials>;

/**
 * The deployment's Unipile credentials: the service key and the webhook secret. They are kept encrypted in the same
 * vault and table as the other integration providers (`integration_provider_configs`, id `unipile`), never in an
 * environment variable, a log or an error. Read on every use, so the API and the workers see a change at once.
 */
export class UnipileSettings {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch; baseUrl?: string } = {},
  ) {}

  private bridgeFor(apiKey: string): UnipileBridge {
    return createUnipileBridge(
      createUnipileClient({
        baseUrl: this.options.baseUrl ?? UNIPILE_BASE_URL,
        apiKey,
        ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      }),
    );
  }

  async configured(): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: PROVIDER_ID },
        select: { id: true },
      }),
    );
  }

  /** The bridge that talks to Unipile with the saved key, and the secret that signs its webhooks. */
  async resolve(): Promise<{ bridge: UnipileBridge; webhookSecret: string } | undefined> {
    const row = await this.prisma.integrationProviderConfig.findUnique({
      where: { id: PROVIDER_ID },
    });
    if (!row) return undefined;
    const credentials = StoredCredentials.parse(
      JSON.parse(await this.secrets.load(row.ciphertext, RECORD_ID)),
    );
    return { bridge: this.bridgeFor(credentials.apiKey), webhookSecret: credentials.webhookSecret };
  }

  async save(credentials: UnipileCredentials, context: AdapterContext): Promise<void> {
    try {
      // Exercises an authenticated call before replacing working credentials.
      await this.bridgeFor(credentials.apiKey).listAccounts();
    } catch {
      // Provider errors can carry credentials or account details.
      throw new Error("Could not verify these credentials");
    }
    const stored = await this.secrets.put(JSON.stringify(credentials), context, {
      recordId: RECORD_ID,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id: PROVIDER_ID },
      create: { id: PROVIDER_ID, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}
