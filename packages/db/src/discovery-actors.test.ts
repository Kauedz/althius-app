import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DISCOVERY_ACTORS,
  isStaleJobTemplate,
  listDiscoveryActorsForSignal,
  recordDiscoveryActorCost,
  recordDiscoveryActorHealth,
  seedDiscoveryActors,
} from "./discovery-actors.js";
import { recordDiscoveryMatchEvents, summarizePilotMetrics } from "./discovery-entities.js";

describe("discoveryActors seed and repo", () => {
  it("seeds expanded actor safety catalog idempotently without overwriting existing rows", async () => {
    const store = new Map<string, Record<string, unknown>>();
    const db = {
      discoveryActor: {
        findUnique: vi.fn(
          async ({ where }: { where: { signal_actorId: { signal: string; actorId: string } } }) => {
            const key = `${where.signal_actorId.signal}:${where.signal_actorId.actorId}`;
            return store.has(key) ? { id: key } : null;
          },
        ),
        upsert: vi.fn(
          async ({
            where,
            create,
          }: {
            where: { signal_actorId: { signal: string; actorId: string } };
            create: Record<string, unknown>;
          }) => {
            const key = `${where.signal_actorId.signal}:${where.signal_actorId.actorId}`;
            store.set(key, { id: key, ...create });
            return store.get(key);
          },
        ),
        findMany: vi.fn(async ({ where }: { where?: { signal?: string; enabled?: boolean } }) =>
          [...store.values()]
            .filter(
              (row) =>
                (!where?.signal || row.signal === where.signal) &&
                (where?.enabled === undefined || row.enabled === where.enabled),
            )
            .sort((a, b) => Number(a.priority) - Number(b.priority)),
        ),
        update: vi.fn(async () => ({})),
      },
    };

    const insertedFirst = await seedDiscoveryActors(db as never);
    expect(insertedFirst).toBe(DEFAULT_DISCOVERY_ACTORS.length);
    const metaActors = await listDiscoveryActorsForSignal(db as never, "anuncios-meta");
    expect(metaActors.map((a) => a.actorId)).toEqual([
      "curious_coder~facebook-ads-library-scraper",
      "apify~facebook-ads-scraper",
    ]);
    expect(metaActors[0]?.build).toBe("2.7.29");
    const linkedInActors = await listDiscoveryActorsForSignal(db as never, "anuncios-linkedin");
    expect(linkedInActors.map((a) => a.actorId)).toEqual([
      "silva95gustavo~linkedin-ad-library-scraper",
    ]);
    expect(linkedInActors[0]?.inputTemplate).toMatchObject({ skipDetails: true });

    const insertedSecond = await seedDiscoveryActors(db as never);
    expect(insertedSecond).toBe(0);
    expect(db.discoveryActor.upsert).toHaveBeenCalledTimes(DEFAULT_DISCOVERY_ACTORS.length);
  });

  it("smooths observed actor cost via EMA and updates health toggles", async () => {
    const update = vi.fn(async () => ({}));
    const db = {
      discoveryActor: {
        findUnique: vi.fn(async () => ({ observedCostMicros: 1_000 })),
        update,
      },
    };
    await recordDiscoveryActorCost(db as never, "a1", 2_000);
    expect(update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { observedCostMicros: 1_300 },
    });

    await recordDiscoveryActorHealth(db as never, "a1", {
      ok: false,
      note: "timeout",
      disableOnFailure: true,
    });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: "a1" },
      data: expect.objectContaining({ lastHealthOk: false, healthNote: "timeout", enabled: false }),
    });
  });
});

describe("stale job actor templates", () => {
  it("recognizes the broken defaults whatever the key order, and not operator edits", () => {
    expect(
      isStaleJobTemplate("valig~linkedin-jobs-scraper", { limit: "{{limit}}", urls: "{{urls}}" }),
    ).toBe(true);
    expect(
      isStaleJobTemplate("curious_coder~linkedin-jobs-scraper", {
        urls: "{{urls}}",
        scrapeCompany: true,
        limitPerSource: "{{limit}}",
      }),
    ).toBe(true);
    expect(
      isStaleJobTemplate("valig~linkedin-jobs-scraper", { keywords: "x", urls: "{{urls}}" }),
    ).toBe(false);
    expect(isStaleJobTemplate("compass~crawler-google-places", { urls: "{{urls}}" })).toBe(false);
    // The month that was fixed before the search's window reached the actor moves to the window placeholder.
    expect(
      isStaleJobTemplate("bebity~linkedin-jobs-scraper", {
        rows: "{{limit}}",
        titles: "{{queries}}",
        locations: ["{{location}}"],
        publishedAt: "r2592000",
      }),
    ).toBe(true);
    expect(
      isStaleJobTemplate("bebity~linkedin-jobs-scraper", {
        rows: "{{limit}}",
        titles: "{{queries}}",
        locations: ["{{location}}"],
        publishedAt: "{{postedWithin}}",
      }),
    ).toBe(false);
  });

  it("moves a row still on a broken default to the current template", async () => {
    const update = vi.fn(async () => ({}));
    const db = {
      discoveryActor: {
        findUnique: vi.fn(
          async ({ where }: { where: { signal_actorId: { signal: string; actorId: string } } }) =>
            where.signal_actorId.actorId === "valig~linkedin-jobs-scraper" &&
            where.signal_actorId.signal === "abertura-de-vagas"
              ? { id: "v1", inputTemplate: { urls: "{{urls}}", limit: "{{limit}}" } }
              : { id: "other", inputTemplate: { custom: true } },
        ),
        upsert: vi.fn(),
        update,
      },
    };
    await seedDiscoveryActors(db as never);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "v1" },
      data: {
        priority: 2,
        inputTemplate: {
          keywords: "{{keywordsOr}}",
          location: "{{location}}",
          datePosted: "{{postedWithin}}",
          limit: "{{limit}}",
        },
      },
    });
  });
});

describe("discoveryEntities and pilot metrics", () => {
  it("records match events and aggregates tier/layer/domainOrigin metrics cleanly", async () => {
    const events: Record<string, unknown>[] = [];
    const db = {
      discoveryMatchEvent: {
        createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => {
          events.push(...data);
          return { count: data.length };
        }),
        findMany: vi.fn(async () => events),
      },
      $queryRaw: vi.fn(async () => [{ usd: 50_000n, brl: 250_000n, sum: 50_000n }]),
    };

    const written = await recordDiscoveryMatchEvents(db as never, [
      {
        spaceId: "s1",
        roundId: "r1",
        signal: "anuncios-meta",
        entityName: "Acme SA",
        domain: "acme.com.br",
        domainOrigin: "scraped",
        cnpj: "12345678000195",
        layer: "B",
        method: "email_domain",
        confidence: 94,
        tier: "high",
        passedFilter: true,
        delivered: true,
      },
      {
        spaceId: "s1",
        roundId: "r1",
        signal: "anuncios-meta",
        entityName: "Beta App",
        domain: null,
        domainOrigin: "none",
        layer: "none",
        method: "none",
        confidence: 0,
        tier: "low",
        leftReason: "no_cnpj",
      },
    ]);
    expect(written).toBe(2);

    const summary = await summarizePilotMetrics(db as never, { spaceId: "s1", roundId: "r1" });
    expect(summary.totalEvents).toBe(2);
    expect(summary.highConfidence).toBe(1);
    expect(summary.lowConfidence).toBe(1);
    expect(summary.delivered).toBe(1);
    expect(summary.byLayer).toEqual({ B: 1, none: 1 });
    expect(summary.byDomainOrigin).toEqual({ scraped: 1, none: 1 });
    expect(summary.byLeftReason).toEqual({ no_cnpj: 1 });
  });
});
