import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";

const Stored = z.object({ token: z.string().min(1) });

/**
 * One operator key for a data service the product calls for everyone: kept encrypted in the same vault and table as
 * the other integration providers, set by an admin from the app and never read back, put in an environment variable,
 * a log or an error. Read on every use, so a change reaches every instance at once.
 */
export class OperatorKey {
  private readonly recordId: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly options: {
      /** The id of the row in the integration providers table. */
      providerId: string;
      /** Whether the service accepts the key. It throws or answers false for one it does not. */
      verify: (token: string) => Promise<boolean>;
    },
  ) {
    this.recordId = `integration-provider:${options.providerId}`;
  }

  async configured(): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: this.options.providerId },
        select: { id: true },
      }),
    );
  }

  /** The key to call with, or nothing before an admin has saved one. */
  async resolve(): Promise<string | undefined> {
    const row = await this.prisma.integrationProviderConfig.findUnique({
      where: { id: this.options.providerId },
    });
    if (!row) return undefined;
    return Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, this.recordId))).token;
  }

  /** Takes the saved key out. Lookups answer "not set up" until an admin saves another. */
  async remove(): Promise<void> {
    await this.prisma.integrationProviderConfig.deleteMany({
      where: { id: this.options.providerId },
    });
  }

  async save(input: { token: string }, context: AdapterContext): Promise<void> {
    const token = input.token.trim();
    // Whatever the service said can carry the key or account details, so only our own words leave here.
    const accepted = await this.options.verify(token).catch(() => false);
    if (!accepted) throw new Error("Could not verify this key");
    const stored = await this.secrets.put(JSON.stringify({ token }), context, {
      recordId: this.recordId,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id: this.options.providerId },
      create: { id: this.options.providerId, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}
