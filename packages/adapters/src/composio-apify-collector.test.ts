import { describe, expect, it, vi } from "vitest";
import {
  APIFY_ACTOR_UNSET,
  APIFY_NOT_CONNECTED,
  APIFY_RUN_ACTOR_TOOL,
  apifyActorsFromEnv,
  createComposioApifyCollector,
  routeSignalCollectors,
} from "./composio-apify-collector.js";
import type { SignalCollectorProvider } from "./treg-signal-collector.js";

const tag = { organizationId: "org_1", spaceId: "ws_1" };
const target = { name: "Acme", domain: "acme.com.br" };
const connection = {
  id: "conn-1",
  provider: "apify",
  displayName: "Apify",
  providerRef: "ca_123",
};

function composio(events: unknown[]) {
  return {
    execute: vi.fn(async function* () {
      for (const event of events) yield event;
    }),
  };
}

function collector(
  provider: ReturnType<typeof composio> | undefined,
  options: { connected?: boolean; actors?: Record<string, string | undefined> } = {},
) {
  return createComposioApifyCollector({
    resolve: async () => provider as never,
    connections: {
      forSpace: vi.fn(async () =>
        options.connected === false ? null : { userId: "u-admin", connection },
      ),
    },
    actors: apifyActorsFromEnv(
      options.actors ?? { SIGNALS_APIFY_ACTOR_RECLAME_AQUI: "someone~reclame-aqui" },
    ),
  });
}

describe("the Apify collector through Composio", () => {
  it("runs the source's actor on the workspace's Apify connection and keeps only the evidence", async () => {
    const provider = composio([
      {
        type: "result",
        data: {
          data: [
            {
              title: "Cobrança indevida",
              url: "https://www.reclameaqui.com.br/acme/cobranca-indevida",
              description: "Fui cobrado duas vezes",
              date: "2026-10-30",
            },
          ],
        },
      },
    ]);
    const result = await collector(provider).collect(target, "reclame-aqui", tag);
    expect(provider.execute).toHaveBeenCalledWith(
      {
        tool: APIFY_RUN_ACTOR_TOOL,
        args: {
          actorId: "someone~reclame-aqui",
          input: { query: "Acme", searchTerms: ["Acme"], maxItems: 10 },
          limit: 10,
          maxItems: 10,
          timeout: 120,
          format: "json",
        },
        executionId: expect.any(String),
      },
      expect.objectContaining({
        spaceId: "ws_1",
        userId: "u-admin",
        connectedProviders: ["apify"],
        connectedConnections: [
          expect.objectContaining({ id: "conn-1", connectorId: "composio", providerRef: "ca_123" }),
        ],
      }),
    );
    expect(result).toMatchObject({
      sourceId: "reclame-aqui",
      costMicros: 0,
      items: [
        {
          url: "https://www.reclameaqui.com.br/acme/cobranca-indevida",
          title: "Cobrança indevida",
        },
      ],
    });
    expect(result.error).toBeUndefined();
  });

  it("skips a source with no actor set, calling nothing", async () => {
    const provider = composio([]);
    const result = await collector(provider, { actors: {} }).collect(target, "gupy-jobs", tag);
    expect(result).toMatchObject({ items: [], costMicros: 0, error: APIFY_ACTOR_UNSET });
    expect(provider.execute).not.toHaveBeenCalled();
  });

  it("skips while Apify is not connected in Composio or Composio is not set up", async () => {
    const provider = composio([]);
    expect(
      (await collector(provider, { connected: false }).collect(target, "reclame-aqui", tag)).error,
    ).toBe(APIFY_NOT_CONNECTED);
    expect((await collector(undefined).collect(target, "reclame-aqui", tag)).error).toBe(
      APIFY_NOT_CONNECTED,
    );
    expect(provider.execute).not.toHaveBeenCalled();
  });

  it("reports an Apify failure as an error of the source", async () => {
    const provider = composio([{ type: "error", message: "Actor run failed" }]);
    expect(await collector(provider).collect(target, "reclame-aqui", tag)).toMatchObject({
      items: [],
      error: "Actor run failed",
    });
  });
});

describe("routeSignalCollectors", () => {
  const fake = (name: string): SignalCollectorProvider => ({
    collect: vi.fn(async (_target, source) => ({
      sourceId: source,
      items: [],
      costMicros: 0,
      error: name,
    })),
  });

  it("sends the sources only Apify reaches to Apify and the rest to Treg", async () => {
    const treg = fake("treg");
    const apify = fake("apify");
    const routed = routeSignalCollectors({ treg, apify });
    expect((await routed.collect(target, "reclame-aqui", tag)).error).toBe("apify");
    expect((await routed.collect(target, "news", tag)).error).toBe("treg");
  });

  it("never sends an Apify source to Treg", async () => {
    const treg = fake("treg");
    const routed = routeSignalCollectors({ treg });
    expect((await routed.collect(target, "gupy-jobs", tag)).error).toBe(APIFY_NOT_CONNECTED);
    expect(treg.collect).not.toHaveBeenCalled();
  });
});
