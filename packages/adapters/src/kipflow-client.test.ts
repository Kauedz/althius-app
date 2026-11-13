import type { AdapterContext } from "@althius/adapter-kit";
import { brlToCostMicros } from "@althius/contracts";
import { getLogger } from "@althius/logging";
import { describe, expect, it, vi } from "vitest";
import { EnrichmentCallError } from "./enrichment.js";
import { KIPFLOW_BASE_URL, kipflowCall, kipflowSettings, loggablePath } from "./kipflow-client.js";

const TOKEN = "kf-test-key";

/** A stand-in for the service: one answer for every call, and what it was asked. */
function service(status: number, body: unknown = {}) {
  return vi.fn(async (_url: string, _init?: RequestInit) => {
    return new Response(JSON.stringify(body), { status });
  });
}

const asked = (fetcher: ReturnType<typeof service>) =>
  fetcher.mock.calls[0] as unknown as [
    string,
    { method: string; headers: Record<string, string>; body?: string },
  ];

describe("kipflowCall", () => {
  it("sends the key in its header, the query in the address, and answers what came in data", async () => {
    const fetcher = service(200, { success: true, data: { cnpj: "32179061000154" } });
    const data = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/32179061000154",
      query: { datasets: "partners", size: 5, skipped: undefined },
      fetcher: fetcher as never,
    });
    expect(data).toEqual({ cnpj: "32179061000154" });
    const [url, init] = asked(fetcher);
    expect(url).toBe(`${KIPFLOW_BASE_URL}/v2/companies/32179061000154?datasets=partners&size=5`);
    expect(init.method).toBe("GET");
    expect(init.headers["X-API-Key"]).toBe(TOKEN);
    expect(url).not.toContain(TOKEN);
  });

  it("posts a body as JSON", async () => {
    const fetcher = service(200, { success: true, data: [] });
    await kipflowCall({
      token: TOKEN,
      method: "POST",
      path: "/v2/companies/search",
      body: { $size: 2 },
      fetcher: fetcher as never,
    });
    const [, init] = asked(fetcher);
    expect(init.method).toBe("POST");
    expect(init.headers["content-type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ $size: 2 }));
  });

  it("reports what the service says it charged, in reais, as the ledger keeps it", async () => {
    const onCost = vi.fn();
    await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      referenceBrl: 0.07,
      onCost,
      fetcher: service(200, { data: {}, cost: 0.02 }) as never,
    });
    expect(onCost).toHaveBeenCalledTimes(1);
    expect(onCost).toHaveBeenCalledWith(brlToCostMicros(0.02));
  });

  it("reports the price list's value when the answer does not say what it cost", async () => {
    const onCost = vi.fn();
    await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      referenceBrl: 0.07,
      onCost,
      fetcher: service(200, { data: {} }) as never,
    });
    expect(onCost).toHaveBeenCalledWith(brlToCostMicros(0.07));
  });

  it("takes a cost of zero as the answer: nothing is charged, and the price list does not stand in for it", async () => {
    const onCost = vi.fn();
    await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1/debts",
      referenceBrl: 0.49,
      onCost,
      fetcher: service(200, { data: {}, cost: 0 }) as never,
    });
    expect(onCost).not.toHaveBeenCalled();
  });

  it("answers null for what the service does not know, at no cost", async () => {
    const onCost = vi.fn();
    const data = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      referenceBrl: 0.07,
      onCost,
      fetcher: service(404) as never,
    });
    expect(data).toBeNull();
    expect(onCost).not.toHaveBeenCalled();
  });

  it.each([
    [401, "not_configured"],
    [403, "not_configured"],
    [402, "out_of_balance"],
    [429, "unavailable"],
    [500, "unavailable"],
  ])("turns a %i into %s, without repeating the service's words", async (status, kind) => {
    const failure = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      fetcher: service(status, { error: { message: `secret detail ${TOKEN}` } }) as never,
      retryAfterMs: 1,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EnrichmentCallError);
    expect((failure as EnrichmentCallError).kind).toBe(kind);
    expect((failure as EnrichmentCallError).status).toBe(status);
    expect((failure as Error).message).not.toContain(TOKEN);
  });

  it("asks again once, after a beat, when the service says the request limit was reached", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
    const data = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      fetcher: fetcher as never,
      retryAfterMs: 1,
    });
    expect(data).toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("gives up with 'unavailable' when the limit is still reached after the second ask", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 429 }));
    const failure = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      fetcher: fetcher as never,
      retryAfterMs: 1,
    }).catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("unavailable");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("never logs who was looked up: the CNPJ, the domain and the profile are taken out of the path", async () => {
    const logged: unknown[] = [];
    const spy = vi.spyOn(getLogger(), "warn").mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
    try {
      await kipflowCall({
        token: TOKEN,
        path: "/v2/contacts/people/by-social-id/ana-souza-123/emails",
        fetcher: service(500) as never,
      }).catch(() => undefined);
      await kipflowCall({
        token: TOKEN,
        path: "/v2/companies/11222333000181/debts",
        fetcher: service(500) as never,
      }).catch(() => undefined);
      await kipflowCall({
        token: TOKEN,
        path: "/v2/companies/by-domain/acme.com.br",
        fetcher: service(500) as never,
      }).catch(() => undefined);
      const text = JSON.stringify(logged);
      expect(text).not.toContain("ana-souza-123");
      expect(text).not.toContain("11222333000181");
      expect(text).not.toContain("acme.com.br");
      expect(text).toContain("/by-social-id/:profile/emails");
      expect(text).toContain("/v2/companies/:cnpj/debts");
      expect(text).toContain("/by-domain/:domain");
    } finally {
      spy.mockRestore();
    }
  });

  it("turns the identifiers of a path into names", () => {
    expect(loggablePath("/v2/legal/parties/cnpj/11222333000181")).toBe(
      "/v2/legal/parties/cnpj/:cnpj",
    );
    expect(loggablePath("/v2/legal/parties/cnpj/11222333")).toBe("/v2/legal/parties/cnpj/:cnpj");
    expect(loggablePath("/v2/social/people/search")).toBe("/v2/social/people/search");
  });

  it("is unavailable when the service cannot be reached", async () => {
    const failure = await kipflowCall({
      token: TOKEN,
      path: "/v2/companies/1",
      fetcher: vi.fn(async () => {
        throw new Error("network down");
      }) as never,
    }).catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("unavailable");
    expect((failure as EnrichmentCallError).status).toBeUndefined();
  });
});

const context = {
  operationId: "op",
  traceId: "t",
  spaceId: "ws",
  userId: "owner",
} as AdapterContext;

function setup(fetcher: unknown) {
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
  const settings = kipflowSettings(prisma as never, secrets as never, { fetch: fetcher as never });
  return { settings, prisma, vault, rows };
}

describe("kipflowSettings", () => {
  it("is not configured until a key is saved", async () => {
    const { settings } = setup(service(404));
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });

  it.each([[404], [400], [402], [200]])(
    "keeps a key the service lets in (it answers %i), encrypted, under its own row",
    async (status) => {
      const fetcher = service(status, { data: {} });
      const { settings, prisma, vault, rows } = setup(fetcher);
      await settings.save({ token: `  ${TOKEN}  ` }, context);
      const [url, init] = asked(fetcher);
      expect(url).toBe(`${KIPFLOW_BASE_URL}/v2/companies/00000000000000`);
      expect(init.headers["X-API-Key"]).toBe(TOKEN);
      expect(JSON.stringify(prisma.integrationProviderConfig.upsert.mock.calls)).not.toContain(
        TOKEN,
      );
      expect([...rows.keys()]).toEqual(["kipflow"]);
      expect(vault.get("ct-1")).toContain(TOKEN);
      expect(await settings.configured()).toBe(true);
      expect(await settings.resolve()).toBe(TOKEN);
    },
  );

  it.each([[401], [403], [429], [500]])(
    "refuses a key when the service answers %i, in our own words",
    async (status) => {
      const { settings, prisma } = setup(service(status));
      await expect(settings.save({ token: TOKEN }, context)).rejects.toThrow(
        "Could not verify this key",
      );
      expect(prisma.integrationProviderConfig.upsert).not.toHaveBeenCalled();
    },
  );

  it("refuses a key when the service cannot be reached", async () => {
    const { settings } = setup(
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(settings.save({ token: TOKEN }, context)).rejects.toThrow(
      "Could not verify this key",
    );
  });

  it("takes the key out", async () => {
    const { settings } = setup(service(404));
    await settings.save({ token: TOKEN }, context);
    await settings.remove();
    expect(await settings.configured()).toBe(false);
    expect(await settings.resolve()).toBeUndefined();
  });
});
