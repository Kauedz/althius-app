import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";
import { APIFY_BASE_URL } from "./apify-client.js";

const PROVIDER_ID = "apify";
const RECORD_ID = `integration-provider:${PROVIDER_ID}`;

const Stored = z.object({ token: z.string().min(1) });

/**
 * The operator's key for the second data service, kept the same way as the first one (`EnrichmentSettings`): encrypted
 * in the same vault and table as the other integration providers, set by an admin from the app and never read back.
 */
export class ApifySettings {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch } = {},
  ) {}

  async configured(): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: PROVIDER_ID },
        select: { id: true },
      }),
    );
  }

  /** The key to call with, or nothing before an admin has saved one. */
  async resolve(): Promise<string | undefined> {
    const row = await this.prisma.integrationProviderConfig.findUnique({
      where: { id: PROVIDER_ID },
    });
    if (!row) return undefined;
    const { token } = Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, RECORD_ID)));
    return token;
  }

  /** Takes the saved key out. Lookups answer "not set up" until an admin saves another. */
  async remove(): Promise<void> {
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id: PROVIDER_ID } });
  }

  async save(input: { token: string }, context: AdapterContext): Promise<void> {
    const token = input.token.trim();
    try {
      const response = await (this.options.fetch ?? fetch)(`${APIFY_BASE_URL}/users/me`, {
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("rejected");
    } catch {
      // Whatever the service said can carry the key or account details.
      throw new Error("Could not verify this key");
    }
    const stored = await this.secrets.put(JSON.stringify({ token }), context, {
      recordId: RECORD_ID,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id: PROVIDER_ID },
      create: { id: PROVIDER_ID, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}
