import { describe, expect, it, vi } from "vitest";
import {
  APIFY_ACTOR_UNSET,
  APIFY_NOT_CONNECTED,
  APIFY_RUN_ACTOR_TOOL,
  apifyActorsFromEnv,
  createComposioApifyCollector,
  DEFAULT_APIFY_ACTOR_GUPY,
  DEFAULT_APIFY_ACTOR_RECLAME_AQUI,
  normalizeApifyEvidence,
  RESERVE_APIFY_ACTOR_GUPY,
  RESERVE_APIFY_ACTOR_RECLAME_AQUI,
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
  it("defaults to blackfalcondata for Reclame Aqui and zen-studio for Gupy when env is empty", () => {
    const actors = apifyActorsFromEnv({});
    expect(actors["reclame-aqui"]?.actorId).toBe(DEFAULT_APIFY_ACTOR_RECLAME_AQUI);
    expect(actors["gupy-jobs"]?.actorId).toBe(DEFAULT_APIFY_ACTOR_GUPY);
    expect(DEFAULT_APIFY_ACTOR_RECLAME_AQUI).toBe("blackfalcondata~reclameaqui-scraper");
    expect(DEFAULT_APIFY_ACTOR_GUPY).toBe("zen-studio~gupy-jobs-scraper");
    expect(RESERVE_APIFY_ACTOR_RECLAME_AQUI).toBe("memo23~reclameaqui-scraper");
    expect(RESERVE_APIFY_ACTOR_GUPY).toBe("latinamericadata~gupy-vagas-brasil");
  });

  it("allows overriding actor IDs via environment variables", () => {
    const actors = apifyActorsFromEnv({
      SIGNALS_APIFY_ACTOR_RECLAME_AQUI: "custom/my-ra-scraper",
      SIGNALS_APIFY_ACTOR_GUPY: "custom/my-gupy-scraper",
    });
    expect(actors["reclame-aqui"]?.actorId).toBe("custom~my-ra-scraper");
    expect(actors["gupy-jobs"]?.actorId).toBe("custom~my-gupy-scraper");
  });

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
          input: expect.objectContaining({
            companies: ["acme", "Acme"],
            includeCompanyProfile: true,
            scrapeComplaints: true,
            maxItems: 10,
          }),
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
          confidence: 0.85,
        },
      ],
    });
    expect(result.error).toBeUndefined();
  });

  it("maps Reclame Aqui company reputation and complaints to signal evidence with confidence and dedupeKey", () => {
    const companyRow = {
      recordType: "company",
      companyId: "12345",
      name: "Acme Brasil",
      fantasyName: "Acme",
      companyUrl: "https://www.reclameaqui.com.br/empresa/acme/",
      finalScore: 8.9,
      reputationLabel: "Ótimo",
      responseRate: 98.5,
      resolutionRate: 91.2,
      recommendationRate: 82.0,
      complaints30Days: 14,
      scrapedAt: "2026-11-01T12:00:00.000Z",
    };
    const complaintRow = {
      recordType: "complaint",
      id: "comp-999",
      url: "https://www.reclameaqui.com.br/acme/atraso-na-entrega_comp-999/",
      title: "Atraso na entrega",
      description: "Produto não chegou no prazo.",
      status: "ANSWERED",
      createdAt: "2026-11-03T10:00:00.000Z",
      solved: false,
      interactions: [
        {
          author: "company",
          messageText: "Pedimos desculpas pelo atraso e enviamos o rastreio.",
        },
      ],
    };

    const evidence = normalizeApifyEvidence("reclame-aqui", [companyRow, complaintRow], target);
    expect(evidence).toHaveLength(2);

    expect(evidence[0]).toMatchObject({
      sourceId: "reclame-aqui",
      url: "https://www.reclameaqui.com.br/empresa/acme/",
      title: "Acme no Reclame Aqui: nota 8.9 (Ótimo)",
      snippet: expect.stringContaining("Nota 8.9/10 (Ótimo). Taxa de resposta: 98.5%."),
      publishedAt: "2026-11-01T12:00:00.000Z",
      confidence: 0.95,
      dedupeKey: "reclame-aqui:company:12345",
    });

    expect(evidence[1]).toMatchObject({
      sourceId: "reclame-aqui",
      url: "https://www.reclameaqui.com.br/acme/atraso-na-entrega_comp-999/",
      title: "Atraso na entrega",
      snippet: expect.stringContaining(
        "[ANSWERED] Produto não chegou no prazo. | Resposta da empresa:",
      ),
      publishedAt: "2026-11-03T10:00:00.000Z",
      confidence: 0.85,
      dedupeKey: "reclame-aqui:complaint:comp-999",
    });
  });

  it("maps Gupy job listings to signal evidence with workplace, snippet, confidence and dedupeKey", () => {
    const jobRow = {
      id: 98765,
      name: "Engenheiro de Dados Pleno",
      companyName: "Acme Corp",
      jobUrl: "https://acme.gupy.io/job/98765",
      workplaceType: "Remoto",
      city: "São Paulo",
      state: "SP",
      descriptionPlainText: "Buscamos profissional experiente em Python, SQL e Databricks.",
      publishedDate: "2026-11-02T15:30:00.000Z",
    };

    const evidence = normalizeApifyEvidence("gupy-jobs", [jobRow], target);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      sourceId: "gupy-jobs",
      url: "https://acme.gupy.io/job/98765",
      title: "Engenheiro de Dados Pleno - Acme Corp",
      snippet: expect.stringContaining("[Remoto] São Paulo/SP: Buscamos profissional"),
      publishedAt: "2026-11-02T15:30:00.000Z",
      confidence: 0.9,
      dedupeKey: "gupy-jobs:98765",
    });
  });

  it("skips a source with no actor set, calling nothing", async () => {
    const provider = composio([]);
    const result = await collector(provider, {
      actors: { SIGNALS_APIFY_ACTOR_GUPY: "" },
    }).collect(target, "gupy-jobs", tag);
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
