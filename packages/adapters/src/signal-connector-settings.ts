import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { SignalKeyConnector } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  connectedSignalConnectors,
  removeSignalConnector,
  saveSignalConnector,
  signalConnectorCiphertext,
} from "@althius/db";
import { z } from "zod";

/** A free call that only answers for a key the service accepts, per connector. */
const CHECKS: Record<SignalKeyConnector, (token: string) => { url: string; init: RequestInit }> = {
  apify: (token) => ({
    url: "https://api.apify.com/v2/users/me",
    init: { headers: { accept: "application/json", authorization: `Bearer ${token}` } },
  }),
};

const Stored = z.object({ token: z.string().min(1) });

function recordId(spaceId: string, connectorId: SignalKeyConnector) {
  return `signal-connector:${spaceId}:${connectorId}`;
}

/**
 * The keys a workspace adds so more signals can run, such as its own Apify account (which bills the workspace, not
 * the platform). Kept encrypted in the vault, checked before saving, never read back to the screen, a log or an
 * error.
 */
export class SignalConnectorSettings {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch } = {},
  ) {}

  connected(spaceId: string): Promise<Set<SignalKeyConnector>> {
    return connectedSignalConnectors(this.prisma, spaceId);
  }

  async resolve(spaceId: string, connectorId: SignalKeyConnector): Promise<string | undefined> {
    const ciphertext = await signalConnectorCiphertext(this.prisma, spaceId, connectorId);
    if (!ciphertext) return undefined;
    return Stored.parse(
      JSON.parse(await this.secrets.load(ciphertext, recordId(spaceId, connectorId))),
    ).token;
  }

  async save(
    input: { spaceId: string; connectorId: SignalKeyConnector; token: string; userId: string },
    context: AdapterContext,
  ): Promise<void> {
    const token = input.token.trim();
    const check = CHECKS[input.connectorId](token);
    try {
      const response = await (this.options.fetch ?? fetch)(check.url, check.init);
      if (!response.ok) throw new Error("rejected");
    } catch {
      // Whatever the service said can carry the key or account details.
      throw new Error("Could not verify this key");
    }
    const stored = await this.secrets.put(JSON.stringify({ token }), context, {
      recordId: recordId(input.spaceId, input.connectorId),
    });
    await saveSignalConnector(this.prisma, {
      spaceId: input.spaceId,
      connectorId: input.connectorId,
      ciphertext: stored.ciphertext,
      userId: input.userId,
    });
  }

  remove(spaceId: string, connectorId: SignalKeyConnector): Promise<void> {
    return removeSignalConnector(this.prisma, spaceId, connectorId);
  }
}
