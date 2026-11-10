import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";

/** The standard address of the enrichment service. */
export const ENRICHMENT_BASE_URL = "https://treg.to";

const PROVIDER_ID = "enrichment";
const RECORD_ID = `integration-provider:${PROVIDER_ID}`;
/** A free, cheap call that only answers for a key the service accepts. */
const CHECK_PATH =
  "/call/enrichlayer.person.profile-picture?person_profile_url=https%3A%2F%2Fwww.linkedin.com%2Fin%2Fsatyanadella";

const Stored = z.object({ token: z.string().min(1) });

/**
 * The operator's enrichment key, which the product uses to look data up for everyone. It is kept encrypted in the same
 * vault and table as the other integration providers (id `enrichment`), set by an admin from the app and never read
 * back, put in an environment variable, a log or an error. Read on every use, so a change reaches every instance at once.
 */
export class EnrichmentSettings {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch; baseUrl?: string } = {},
  ) {}

  private get baseUrl(): string {
    return (this.options.baseUrl ?? ENRICHMENT_BASE_URL).replace(/\/+$/, "");
  }

  async configured(): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: PROVIDER_ID },
        select: { id: true },
      }),
    );
  }

  /** Where to call and the key to call with, or nothing before an admin has saved one. */
  async resolve(): Promise<{ baseUrl: string; token: string } | undefined> {
    const row = await this.prisma.integrationProviderConfig.findUnique({
      where: { id: PROVIDER_ID },
    });
    if (!row) return undefined;
    const { token } = Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, RECORD_ID)));
    return { baseUrl: this.baseUrl, token };
  }

  /** Takes the saved key out. Lookups answer "not set up" until an admin saves another. */
  async remove(): Promise<void> {
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id: PROVIDER_ID } });
  }

  async save(input: { token: string }, context: AdapterContext): Promise<void> {
    const token = input.token.trim();
    try {
      const response = await (this.options.fetch ?? fetch)(`${this.baseUrl}${CHECK_PATH}`, {
        headers: { accept: "application/json", "X-Treg-Token": token },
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
