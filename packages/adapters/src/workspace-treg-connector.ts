import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { z } from "zod";
import type { ConnectedCommitteeSource } from "./committee-connected-providers.js";
import { RoutedEnrichment } from "./enrichment.js";
import { ENRICHMENT_BASE_URL } from "./enrichment-settings.js";

/** A free, cheap call that only answers for a key the service accepts. */
const CHECK_PATH =
  "/call/enrichlayer.person.profile-picture?person_profile_url=https%3A%2F%2Fwww.linkedin.com%2Fin%2Fsatyanadella";

const Stored = z.object({ token: z.string().min(1) });

function recordIdForSpace(spaceId: string): string {
  const clean = spaceId.trim();
  if (!clean) throw new Error("spaceId is required");
  return `workspace-treg:${clean}`;
}

/**
 * Workspace-scoped Treg.to API key store (G28).
 * Each workspace connects its own Treg.to account using its own API key, encrypted via SecretStore and isolated by
 * `spaceId`. The key is never logged, exposed in errors, or shared across spaces, and calls run on the user's own
 * Treg.to balance rather than Althius's operator account.
 */
export class WorkspaceTregSettings {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch; baseUrl?: string } = {},
  ) {}

  private get baseUrl(): string {
    return (this.options.baseUrl ?? ENRICHMENT_BASE_URL).replace(/\/+$/, "");
  }

  async configured(spaceId: string): Promise<boolean> {
    const id = recordIdForSpace(spaceId);
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id },
        select: { id: true },
      }),
    );
  }

  async resolve(spaceId: string): Promise<{ baseUrl: string; token: string } | undefined> {
    const id = recordIdForSpace(spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({
      where: { id },
    });
    if (!row) return undefined;
    const { token } = Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
    return { baseUrl: this.baseUrl, token };
  }

  async remove(spaceId: string): Promise<void> {
    const id = recordIdForSpace(spaceId);
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id } });
  }

  async save(spaceId: string, input: { token: string }, context: AdapterContext): Promise<void> {
    const id = recordIdForSpace(spaceId);
    const token = input.token.trim();
    if (!token) throw new Error("Could not verify this key");
    try {
      const response = await (this.options.fetch ?? fetch)(`${this.baseUrl}${CHECK_PATH}`, {
        headers: { accept: "application/json", "X-Treg-Token": token },
      });
      if (!response.ok) throw new Error("rejected");
    } catch {
      // Never leak upstream error details that could carry the key or account metadata.
      throw new Error("Could not verify this key");
    }
    const stored = await this.secrets.put(JSON.stringify({ token }), context, {
      recordId: id,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }
}

/**
 * Builds a ConnectedCommitteeSource backed by the workspace's own Treg.to API key (never the operator's key).
 * Calls the same `treg.people.search` / `treg.people.email.find` / `treg.people.phone.find` endpoints via
 * `RoutedEnrichment`, billed directly to the workspace's connected Treg.to account.
 */
export function createWorkspaceTregCommitteeSource(deps: {
  spaceId: string;
  settings: Pick<WorkspaceTregSettings, "resolve">;
  fetcher?: typeof fetch;
}): ConnectedCommitteeSource {
  const routed = new RoutedEnrichment({
    credentials: () => deps.settings.resolve(deps.spaceId),
    ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
  });
  return {
    app: "treg",
    async people(lookup) {
      return routed.people({
        ...(lookup.domain ? { domain: lookup.domain } : {}),
        ...(lookup.company ? { company: lookup.company } : {}),
        roles: lookup.roles,
        limit: lookup.limit,
      });
    },
    async workEmail(lookup) {
      const found = await routed.workEmail({
        fullName: lookup.fullName,
        ...(lookup.domain ? { domain: lookup.domain } : {}),
        ...(lookup.linkedinUrl ? { linkedinUrl: lookup.linkedinUrl } : {}),
      });
      return found?.email ?? null;
    },
    async phone(lookup) {
      return routed.phone({
        fullName: lookup.fullName,
        ...(lookup.domain ? { domain: lookup.domain } : {}),
        ...(lookup.linkedinUrl ? { linkedinUrl: lookup.linkedinUrl } : {}),
        ...(lookup.email ? { email: lookup.email } : {}),
      });
    },
  };
}
