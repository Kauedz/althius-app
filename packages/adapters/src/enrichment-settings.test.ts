import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { EnrichmentSettings } from "./enrichment-settings.js";

const TOKEN = "enrich-token-abc";
const context = {
  operationId: "op",
  traceId: "trace",
  spaceId: "ws",
  userId: "owner",
} as AdapterContext;

function setup(verifyStatus = 200) {
  const rows = new Map<string, { id: string; ciphertext: string }>();
  const vault = new Map<string, string>();
  const prisma = {
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        rows.delete(where.id);
      }),
      upsert: vi.fn(
        async ({ where, create }: { where: { id: string }; create: { ciphertext: string } }) => {
          rows.set(where.id, { id: where.id, ciphertext: create.ciphertext });
        },
      ),
    },
  };
  const secrets = {
    put: vi.fn(async (plaintext: string) => {
      vault.set("ct-1", plaintext);
      return { ciphertext: "ct-1" };
    }),
    load: vi.fn(async (ref: string) => vault.get(ref) ?? ""),
  };
  const fetchMock = vi.fn(async () => new Response("{}", { status: verifyStatus }));
  const settings = new EnrichmentSettings(prisma as never, secrets as never, {
    fetch: fetchMock as never,
    baseUrl: "https://enrich.test",
  });
  return { settings, prisma, secrets, fetchMock, vault };
}

describe("EnrichmentSettings", () => {
  it("is not configured until a key is saved", async () => {
    const { settings } = setup();
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });

  it("checks the key against the service, then keeps it encrypted and hands it back on use", async () => {
    const { settings, fetchMock, vault, prisma } = setup();
    await settings.save({ token: TOKEN }, context);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { headers: Record<string, string> },
    ];
    expect(url).toContain("https://enrich.test/call/enrichlayer.person.profile-picture");
    expect(init.headers["X-Treg-Token"]).toBe(TOKEN);
    expect(JSON.stringify(prisma.integrationProviderConfig.upsert.mock.calls)).not.toContain(TOKEN);
    expect(vault.get("ct-1")).toContain(TOKEN);
    expect(await settings.configured()).toBe(true);
    expect(await settings.resolve()).toEqual({ baseUrl: "https://enrich.test", token: TOKEN });
  });

  it("refuses a key the service does not accept and keeps the one it had", async () => {
    const { settings, prisma } = setup(401);
    await expect(settings.save({ token: TOKEN }, context)).rejects.toThrow(
      "Could not verify this key",
    );
    expect(prisma.integrationProviderConfig.upsert).not.toHaveBeenCalled();
  });

  it("never lets the service's own error text reach the caller", async () => {
    const { settings } = setup();
    const failing = new EnrichmentSettings(
      { integrationProviderConfig: {} } as never,
      {} as never,
      {
        fetch: (async () => {
          throw new Error(`down for ${TOKEN}`);
        }) as never,
      },
    );
    await expect(failing.save({ token: TOKEN }, context)).rejects.toThrow(
      /^Could not verify this key$/,
    );
    expect(settings).toBeDefined();
  });

  it("takes a saved key out, so another can be saved or the service left off", async () => {
    const { settings, prisma } = setup();
    await settings.save({ token: TOKEN }, context);
    expect(await settings.configured()).toBe(true);

    await settings.remove();

    expect(prisma.integrationProviderConfig.deleteMany).toHaveBeenCalledWith({
      where: { id: "enrichment" },
    });
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });
});
