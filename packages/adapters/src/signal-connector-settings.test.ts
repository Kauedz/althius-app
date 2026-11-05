import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { SignalConnectorSettings } from "./signal-connector-settings.js";

const TOKEN = "apify_api_test";
const context = { operationId: "op", traceId: "t", spaceId: "ws", userId: "u1" } as AdapterContext;

function setup(status = 200) {
  const rows = new Map<string, string>();
  const prisma = {
    signalConnector: {
      findMany: vi.fn(async () => [...rows.keys()].map((connectorId) => ({ connectorId }))),
      findUnique: vi.fn(
        async ({ where }: { where: { spaceId_connectorId: { connectorId: string } } }) => {
          const ciphertext = rows.get(where.spaceId_connectorId.connectorId);
          return ciphertext ? { ciphertext } : null;
        },
      ),
      upsert: vi.fn(async ({ create }: { create: { connectorId: string; ciphertext: string } }) => {
        rows.set(create.connectorId, create.ciphertext);
      }),
      deleteMany: vi.fn(async () => {
        rows.clear();
        return { count: 1 };
      }),
    },
  };
  const vault = new Map<string, string>();
  const secrets = {
    put: vi.fn(async (plaintext: string, _ctx: unknown, opts: { recordId: string }) => {
      vault.set("ct", plaintext);
      expect(opts.recordId).toBe("signal-connector:ws:apify");
      return { ciphertext: "ct" };
    }),
    load: vi.fn(async (ref: string) => vault.get(ref) ?? ""),
  };
  const fetchMock = vi.fn(async () => new Response("{}", { status }));
  const settings = new SignalConnectorSettings(prisma as never, secrets as never, {
    fetch: fetchMock as never,
  });
  return { settings, fetchMock, rows };
}

describe("SignalConnectorSettings", () => {
  it("checks an Apify key with a free call, keeps it encrypted and gives it back on use", async () => {
    const { settings, fetchMock, rows } = setup();
    await settings.save(
      { spaceId: "ws", connectorId: "apify", token: ` ${TOKEN} `, userId: "u1" },
      context,
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.apify.com/v2/users/me");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
    expect(rows.get("apify")).toBe("ct");
    expect([...(await settings.connected("ws"))]).toEqual(["apify"]);
    expect(await settings.resolve("ws", "apify")).toBe(TOKEN);
  });

  it("refuses a key the service rejects, without saying what it answered", async () => {
    const { settings, rows } = setup(401);
    await expect(
      settings.save({ spaceId: "ws", connectorId: "apify", token: TOKEN, userId: "u1" }, context),
    ).rejects.toThrow("Could not verify this key");
    expect(rows.size).toBe(0);
  });
});
