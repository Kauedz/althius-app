import type { SecretStore } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  createWorkspaceTregCommitteeSource,
  WorkspaceTregSettings,
} from "./workspace-treg-connector.js";

function memoryVault() {
  const store = new Map<string, string>();
  const prisma = {
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const ciphertext = store.get(where.id);
        return ciphertext ? { id: where.id, ciphertext } : null;
      }),
      upsert: vi.fn(
        async ({ where, create }: { where: { id: string }; create: { ciphertext: string } }) => {
          store.set(where.id, create.ciphertext);
          return { id: where.id, ciphertext: create.ciphertext };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        store.delete(where.id);
        return { count: 1 };
      }),
    },
  };
  const secrets: SecretStore = {
    put: vi.fn(async (plaintext: string, _ctx, opts) => ({
      ciphertext: `enc:${opts?.recordId ?? ""}:${plaintext}`,
      keyId: "k1",
      version: 1,
    })),
    load: vi.fn(async (ciphertext: string, recordId?: string) => {
      const prefix = `enc:${recordId ?? ""}:`;
      if (!ciphertext.startsWith(prefix)) throw new Error("record mismatch");
      return ciphertext.slice(prefix.length);
    }),
    get: vi.fn(),
  } as unknown as SecretStore;
  return { prisma, secrets };
}

describe("WorkspaceTregSettings & workspace Treg.to committee connector (G28)", () => {
  it("isolates Treg.to API keys strictly by spaceId and never leaks the secret in errors", async () => {
    const { prisma, secrets } = memoryVault();
    const okFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const settings = new WorkspaceTregSettings(prisma as never, secrets, {
      fetch: okFetch as unknown as typeof fetch,
    });
    const ctx = {
      operationId: "op",
      traceId: "tr",
      spaceId: "space-a",
      userId: "u1",
      signal: new AbortController().signal,
    };

    await settings.save("space-a", { token: "treg_secret_space_a" }, ctx);
    expect(await settings.configured("space-a")).toBe(true);
    expect(await settings.configured("space-b")).toBe(false);
    expect((await settings.resolve("space-a"))?.token).toBe("treg_secret_space_a");
    expect(await settings.resolve("space-b")).toBeUndefined();

    // Rejected key must not expose the key or upstream body in error message
    const badFetch = vi.fn(
      async () => new Response("invalid token: treg_super_secret_123", { status: 401 }),
    );
    const badSettings = new WorkspaceTregSettings(prisma as never, secrets, {
      fetch: badFetch as unknown as typeof fetch,
    });
    await expect(
      badSettings.save("space-b", { token: "treg_super_secret_123" }, ctx),
    ).rejects.toThrow("Could not verify this key");
    await expect(
      badSettings.save("space-b", { token: "treg_super_secret_123" }, ctx),
    ).rejects.not.toThrow(/treg_super_secret_123/);

    await settings.remove("space-a");
    expect(await settings.configured("space-a")).toBe(false);
  });

  it("calls treg.people.search / email / phone using the workspace's own API key", async () => {
    const seenHeaders: Array<string | null> = [];
    const seenUrls: string[] = [];
    const fetcher = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      seenUrls.push(target);
      seenHeaders.push(new Headers(init?.headers).get("X-Treg-Token"));
      if (target.includes("treg.people.search")) {
        return new Response(
          JSON.stringify({
            output: {
              people: [
                {
                  full_name: "Rita Souza",
                  title: "Diretora de Compras",
                  linkedin_url: "https://linkedin.com/in/rita",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (target.includes("treg.people.email.find")) {
        return new Response(
          JSON.stringify({ output: { email: "rita@acme.com.br", verified: true } }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ output: { phone: "+5511999990000" } }), { status: 200 });
    });

    const source = createWorkspaceTregCommitteeSource({
      spaceId: "space-a",
      settings: {
        resolve: async (spaceId) =>
          spaceId === "space-a"
            ? { baseUrl: "https://treg.to", token: "workspace_user_key_xyz" }
            : undefined,
      },
      fetcher: fetcher as unknown as typeof fetch,
    });

    const members = await source.people({
      domain: "acme.com.br",
      roles: ["Compras"],
      limit: 2,
    });
    expect(members[0]?.fullName).toBe("Rita Souza");
    expect(await source.workEmail?.({ fullName: "Rita Souza", domain: "acme.com.br" })).toBe(
      "rita@acme.com.br",
    );
    expect(await source.phone?.({ fullName: "Rita Souza", domain: "acme.com.br" })).toBe(
      "+5511999990000",
    );

    expect(seenUrls.some((u) => u.includes("/call/treg.people.search"))).toBe(true);
    expect(seenUrls.some((u) => u.includes("/call/treg.people.email.find"))).toBe(true);
    expect(seenUrls.some((u) => u.includes("/call/treg.people.phone.find"))).toBe(true);
    expect(seenHeaders.every((token) => token === "workspace_user_key_xyz")).toBe(true);
  });
});
