import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { ApifySettings } from "./apify-settings.js";

const TOKEN = "apify-token-abc";
const context = {
  operationId: "op",
  traceId: "t",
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
  const settings = new ApifySettings(prisma as never, secrets as never, {
    fetch: fetchMock as never,
  });
  return { settings, prisma, fetchMock, vault };
}

describe("ApifySettings", () => {
  it("is not configured until a key is saved", async () => {
    const { settings } = setup();
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });

  it("checks the key with the service, keeps it encrypted and hands it back on use", async () => {
    const { settings, fetchMock, vault, prisma } = setup();
    await settings.save({ token: `  ${TOKEN}  ` }, context);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { headers: Record<string, string> },
    ];
    expect(url).toContain("/users/me");
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.stringify(prisma.integrationProviderConfig.upsert.mock.calls)).not.toContain(TOKEN);
    expect(vault.get("ct-1")).toContain(TOKEN);
    expect(await settings.resolve()).toBe(TOKEN);
  });

  it("refuses a key the service does not accept, without repeating what it said", async () => {
    const { settings, prisma } = setup(401);
    await expect(settings.save({ token: TOKEN }, context)).rejects.toThrow(
      "Could not verify this key",
    );
    expect(prisma.integrationProviderConfig.upsert).not.toHaveBeenCalled();
  });

  it("takes a saved key out", async () => {
    const { settings } = setup();
    await settings.save({ token: TOKEN }, context);
    await settings.remove();
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });
});
