import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { UnipileSettings } from "./settings.js";

const KEY = "unipile-key-abc";
const SECRET = "whsec-abc";
const context = {
  operationId: "op",
  traceId: "trace",
  spaceId: "ws",
  userId: "owner",
} as AdapterContext;

function setup(fetchStatus = 200) {
  const rows = new Map<string, { id: string; ciphertext: string }>();
  const vault = new Map<string, string>();
  const prisma = {
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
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
    onChange: vi.fn(() => () => {}),
  };
  const fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify({ data: [], has_more: false }), { status: fetchStatus }),
  );
  const settings = new UnipileSettings(prisma as never, secrets as never, {
    fetch: fetchMock as never,
    baseUrl: "https://api.unipile.test",
  });
  return { settings, prisma, secrets, fetchMock, vault };
}

describe("UnipileSettings", () => {
  it("is not configured until credentials are saved", async () => {
    const { settings } = setup();
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });

  it("checks the key with a real call before keeping it, and keeps it only in the secret store", async () => {
    const { settings, prisma, secrets, fetchMock } = setup();
    await settings.save({ apiKey: KEY, webhookSecret: SECRET }, context);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.unipile.test/v2/accounts/?limit=100");
    expect((init.headers as Record<string, string>)["X-API-KEY"]).toBe(KEY);
    expect(secrets.put).toHaveBeenCalledWith(
      JSON.stringify({ apiKey: KEY, webhookSecret: SECRET }),
      context,
      { recordId: "integration-provider:unipile" },
    );
    const row = prisma.integrationProviderConfig.upsert.mock.calls[0] as unknown as [
      { where: { id: string }; create: Record<string, unknown> },
    ];
    expect(row[0].where.id).toBe("unipile");
    expect(JSON.stringify(row[0])).not.toContain(KEY);
    expect(JSON.stringify(row[0])).not.toContain(SECRET);
    expect(await settings.configured()).toBe(true);
  });

  it("refuses credentials Unipile does not accept, keeps nothing and does not repeat them", async () => {
    const { settings, prisma, secrets } = setup(401);
    const error = await settings
      .save({ apiKey: KEY, webhookSecret: SECRET }, context)
      .catch((caught: unknown) => caught);
    expect((error as Error).message).toBe("Could not verify these credentials");
    expect(String((error as Error).message)).not.toContain(KEY);
    expect(secrets.put).not.toHaveBeenCalled();
    expect(prisma.integrationProviderConfig.upsert).not.toHaveBeenCalled();
  });

  it("hands out a bridge that uses the saved key, and the webhook secret", async () => {
    const { settings, fetchMock } = setup();
    await settings.save({ apiKey: KEY, webhookSecret: SECRET }, context);
    fetchMock.mockClear();
    const resolved = await settings.resolve();
    expect(resolved?.webhookSecret).toBe(SECRET);
    await resolved?.bridge.listAccounts();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["X-API-KEY"]).toBe(KEY);
  });
});
