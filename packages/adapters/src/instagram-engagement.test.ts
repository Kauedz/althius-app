import { getMonthlyInstagramEngagementSpendUsd, seedDiscoveryActors } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { ApifySchemaGuard } from "./apify-client.js";
import type { ComposioSchemaGuard } from "./composio-schema-guard.js";
import { resolveInstagramActorToCompany } from "./instagram-company-resolver.js";
import {
  collectInstagramEngagement,
  type InstagramEngagementDeps,
} from "./instagram-engagement.js";

const ACCOUNTS = [
  { id: "acc-acme", name: "Acme Tecnologia", domain: "acme.com.br" },
  { id: "acc-beta", name: "Beta Logistica", domain: "betalog.com" },
];

const CONTACTS = [
  {
    id: "ct-1",
    accountId: "acc-beta",
    name: "Ana Paula",
    handles: [{ kind: "instagram", value: "ana.betalog" }],
  },
];

describe("resolveInstagramActorToCompany", () => {
  it("matches by existing verified instagram handle on TargetContact", () => {
    const match = resolveInstagramActorToCompany({ handle: "@ana.betalog" }, ACCOUNTS, CONTACTS);
    expect(match).toEqual({
      matchedAccountId: "acc-beta",
      matchedContactId: "ct-1",
      confidence: "high",
      reason: "contact_handle",
    });
  });

  it("matches by external URL or bio domain to TargetAccount", () => {
    const byUrl = resolveInstagramActorToCompany(
      { handle: "acme_oficial", externalUrl: "https://www.acme.com.br/contato" },
      ACCOUNTS,
      CONTACTS,
    );
    expect(byUrl).toEqual({
      matchedAccountId: "acc-acme",
      matchedContactId: null,
      confidence: "high",
      reason: "bio_domain",
    });

    const byBioText = resolveInstagramActorToCompany(
      { handle: "alguem", biography: "Atendimento em acme.com.br" },
      ACCOUNTS,
      CONTACTS,
    );
    expect(byBioText).toEqual({
      matchedAccountId: "acc-acme",
      matchedContactId: null,
      confidence: "high",
      reason: "bio_mention_domain",
    });
  });

  it("matches business names cleanly and leaves personal accounts unlinked (no PF leads)", () => {
    const byBiz = resolveInstagramActorToCompany(
      { handle: "acmetec", fullName: "Acme Tecnologia Ltda", isBusinessAccount: true },
      ACCOUNTS,
      CONTACTS,
    );
    expect(byBiz?.matchedAccountId).toBe("acc-acme");
    expect(byBiz?.confidence).toBe("high");

    const byNonBizExact = resolveInstagramActorToCompany(
      { handle: "acmetec", fullName: "Acme Tecnologia", isBusinessAccount: false },
      ACCOUNTS,
      CONTACTS,
    );
    expect(byNonBizExact?.matchedAccountId).toBe("acc-acme");
    expect(byNonBizExact?.confidence).toBe("medium");

    const personal = resolveInstagramActorToCompany(
      { handle: "joao.silva", fullName: "Joao Silva", biography: "Fotografia e viagens" },
      ACCOUNTS,
      CONTACTS,
    );
    expect(personal).toBeNull();
  });
});

function passingComposioGuard(): ComposioSchemaGuard {
  return {
    size: 0,
    validate: vi.fn(async () => ({ ok: true as const })),
    invalidate: vi.fn(),
  };
}

function passingApifyGuard(): ApifySchemaGuard {
  return {
    validate: vi.fn(async () => ({ ok: true as const })),
    invalidate: vi.fn(),
  };
}

function makeDeps(overrides: Partial<InstagramEngagementDeps> = {}) {
  const engagements: Array<Record<string, unknown>> = [];
  const signals: Array<Record<string, unknown>> = [];
  const contactHandles: Array<Record<string, unknown>> = [];
  const profileCache = new Map<string, Record<string, unknown>>();
  const actorHealthUpdates: Array<Record<string, unknown>> = [];

  const prisma = {
    marketingChannel: {
      findFirst: vi.fn(async () => ({ externalAccountId: "ig-biz-1" })),
    },
    connection: {
      findFirst: vi.fn(async () => ({
        id: "conn-ig",
        userId: "user-1",
        provider: "instagram",
        displayName: "Instagram",
        providerRef: "entity-1",
      })),
    },
    targetAccount: {
      findMany: vi.fn(async () => ACCOUNTS),
    },
    targetContact: {
      findMany: vi.fn(async () => CONTACTS),
    },
    targetContactHandle: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        contactHandles.push(data);
        return data;
      }),
    },
    targetAccountSignal: {
      findFirst: vi.fn(
        async ({ where }: { where: { dedupeKey: string } }) =>
          signals.find((s) => s.dedupeKey === where.dedupeKey) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        signals.push(data);
        return data;
      }),
    },
    instagramEngagement: {
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        engagements.push(create);
        return create;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    instagramProfileCache: {
      findMany: vi.fn(async () => [...profileCache.values()]),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        profileCache.set(String(create.handle), create);
        return create;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    discoveryActor: {
      updateMany: vi.fn(async (args: Record<string, unknown>) => {
        actorHealthUpdates.push(args);
        return { count: 1 };
      }),
    },
  } as unknown as InstagramEngagementDeps["prisma"];

  const execute = vi.fn(async function* ({ tool }: { tool: string }) {
    if (tool === "INSTAGRAM_GET_USER_MEDIA") {
      // The real toolkit answers with the list itself as `data`.
      yield {
        type: "result" as const,
        data: {
          data: [{ id: "post-1", permalink: "https://instagram.com/p/abc" }],
          logId: "log_media",
        },
      };
      return;
    }
    if (tool === "INSTAGRAM_GET_POST_COMMENTS") {
      yield {
        type: "result" as const,
        data: {
          data: [
            {
              id: "c1",
              username: "ana.betalog",
              text: "Excelente!",
              timestamp: "2026-11-18T10:00:00Z",
            },
            {
              id: "c2",
              from_user: { username: "joao.pessoal" },
              text: "Legal",
              timestamp: "2026-11-18T10:01:00Z",
            },
          ],
          logId: "log_comments",
        },
      };
      return;
    }
    yield { type: "result" as const, data: {} };
  });

  const deps: InstagramEngagementDeps = {
    prisma,
    composio: async () => ({ execute }),
    composioSchemaGuard: passingComposioGuard(),
    apifySchemaGuard: passingApifyGuard(),
    enabled: true,
    now: () => new Date("2026-11-18T12:00:00.000Z"),
    ...overrides,
  };

  return { deps, engagements, signals, contactHandles, profileCache, actorHealthUpdates, execute };
}

describe("collectInstagramEngagement", () => {
  it("returns empty no-op when flag is disabled", async () => {
    const { deps, execute } = makeDeps({ enabled: false });
    const out = await collectInstagramEngagement(deps, "space-1");
    expect(out.postsScanned).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });

  it("supports dryRun: true without persisting engagements or signals", async () => {
    const { deps, engagements, signals, profileCache, execute } = makeDeps();
    profileCache.set("joao.pessoal", {
      handle: "joao.pessoal",
      fullName: "Joao",
      biography: "Pessoal",
      externalUrl: null,
      isBusinessAccount: false,
      businessCategory: null,
    });

    const out = await collectInstagramEngagement(deps, "space-1", { dryRun: true });
    expect(out.dryRun).toBe(true);
    // Real toolkit slugs and argument names (checked against the Composio Instagram catalog).
    const calls = execute.mock.calls.map(
      (call) => call[0] as unknown as { tool: string; args: Record<string, unknown> },
    );
    expect(calls.map((call) => call.tool)).toEqual([
      "INSTAGRAM_GET_USER_MEDIA",
      "INSTAGRAM_GET_POST_COMMENTS",
    ]);
    expect(calls[1]?.args).toMatchObject({ ig_post_id: "post-1" });
    expect(out.postsScanned).toBe(1);
    expect(out.interactionsSeen).toBe(2);
    expect(out.matchedCompanies).toBe(1);
    expect(out.unmatchedRecorded).toBe(1);
    expect(out.signalsRecorded).toBe(0);
    expect(engagements).toHaveLength(0);
    expect(signals).toHaveLength(0);
  });

  it("uses 7d profile cache to avoid Apify calls and persists engajou-instagram signals on live runs", async () => {
    const fetcher = vi.fn();
    const { deps, engagements, signals, profileCache } = makeDeps({
      apifyToken: async () => "apify-tok",
      fetcher: fetcher as unknown as typeof fetch,
    });
    profileCache.set("joao.pessoal", {
      handle: "joao.pessoal",
      fullName: "Joao",
      biography: "Nada aqui",
      externalUrl: null,
      isBusinessAccount: false,
      businessCategory: null,
    });
    profileCache.set("ana.betalog", {
      handle: "ana.betalog",
      fullName: "Ana",
      biography: null,
      externalUrl: null,
      isBusinessAccount: false,
      businessCategory: null,
    });

    const first = await collectInstagramEngagement(deps, "space-1", { dryRun: false });
    expect(first.profileLookupsUsed).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
    expect(engagements).toHaveLength(2);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      accountId: "acc-beta",
      typeId: "engajou-instagram",
    });

    // Running again is idempotent for TargetAccountSignal.
    const second = await collectInstagramEngagement(deps, "space-1", { dryRun: false });
    expect(second.signalsRecorded).toBe(0);
    expect(signals).toHaveLength(1);
  });

  it("stops before Apify call and marks actor unhealthy when Rule 14 input schema mismatches", async () => {
    const badGuard: ApifySchemaGuard = {
      validate: vi.fn(async () => ({
        ok: false as const,
        reason: "schema_mismatch" as const,
        divergentFields: [{ field: "usernames", reason: "missing_required" as const }],
      })),
      invalidate: vi.fn(),
    };
    const fetcher = vi.fn();
    const { deps, actorHealthUpdates } = makeDeps({
      apifyToken: async () => "apify-tok",
      apifySchemaGuard: badGuard,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const out = await collectInstagramEngagement(deps, "space-1", { dryRun: false });
    expect(fetcher).not.toHaveBeenCalled();
    expect(out.errors).toContain("apify.input_schema_mismatch on profile actor");
    expect(actorHealthUpdates).toHaveLength(1);
    expect(actorHealthUpdates[0]).toMatchObject({
      where: { signal: "engajou-instagram", actorId: "apify~instagram-profile-scraper" },
      data: expect.objectContaining({ lastHealthOk: false }),
    });
  });

  it("never calls Apify when $3 monthly budget from DB spend rows is already exhausted", async () => {
    const fetcher = vi.fn();
    const spendDb = {
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      platformProviderCost: {
        aggregate: vi.fn(async () => ({ _sum: { costMicros: 3_000_000n } })),
      },
    };
    const { deps } = makeDeps({
      apifyToken: async () => "apify-tok",
      fetcher: fetcher as unknown as typeof fetch,
      monthlySpentUsdBeforeRun: (spaceId, monthStart) =>
        getMonthlyInstagramEngagementSpendUsd(spendDb as never, spaceId, monthStart),
    });

    const out = await collectInstagramEngagement(deps, "space-1", { dryRun: false });
    expect(out.costCapReached).toBe(true);
    expect(out.profileLookupsUsed).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("aborts without calling Apify when the monthly spend cannot be read", async () => {
    const fetcher = vi.fn();
    const { deps } = makeDeps({
      apifyToken: async () => "apify-tok",
      fetcher: fetcher as unknown as typeof fetch,
      monthlySpentUsdBeforeRun: async () => {
        throw new Error("database unavailable");
      },
    });

    await expect(collectInstagramEngagement(deps, "space-1", { dryRun: false })).rejects.toThrow(
      "database unavailable",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("caps profile actor maxChargeUsd at remaining run budget after comments fallback spend", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("instagram-comment-scraper")) {
        return new Response(
          JSON.stringify([
            {
              id: "cmt-apify-1",
              ownerUsername: "desconhecido",
              text: "Oi",
              timestamp: "2026-11-18T10:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify([
          {
            username: "desconhecido",
            fullName: "Desconhecido",
            isBusinessAccount: false,
          },
        ]),
        { status: 200 },
      );
    });
    const execute = vi.fn(async function* ({ tool }: { tool: string }) {
      if (tool === "INSTAGRAM_GET_USER_MEDIA") {
        yield {
          type: "result" as const,
          data: { data: [{ id: "post-1", permalink: "https://instagram.com/p/abc" }] },
        };
        return;
      }
      yield { type: "error" as const, message: "comments unavailable" };
    });

    const { deps } = makeDeps({
      apifyToken: async () => "apify-tok",
      composio: async () => ({ execute }),
      fetcher: fetcher as unknown as typeof fetch,
    });

    const out = await collectInstagramEngagement(deps, "space-1", { dryRun: false });
    expect(out.profileLookupsUsed).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const profileCallUrl = String(fetcher.mock.calls[1]?.[0]);
    expect(profileCallUrl).toContain("instagram-profile-scraper");
    const maxCharge = Number(new URL(profileCallUrl).searchParams.get("maxTotalChargeUsd"));
    expect(maxCharge).toBe(0.48);
  });

  it("seeds engajou-instagram discovery actors idempotently across repeated runs", async () => {
    const store = new Map<string, Record<string, unknown>>();
    const db = {
      discoveryActor: {
        findUnique: vi.fn(
          async ({ where }: { where: { signal_actorId: { signal: string; actorId: string } } }) => {
            const key = `${where.signal_actorId.signal}:${where.signal_actorId.actorId}`;
            return store.get(key) ?? null;
          },
        ),
        upsert: vi.fn(async ({ create }: { create: { signal: string; actorId: string } }) => {
          const key = `${create.signal}:${create.actorId}`;
          store.set(key, create);
          return create;
        }),
      },
    };

    const first = await seedDiscoveryActors(db as never);
    const second = await seedDiscoveryActors(db as never);
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);
    expect(store.has("engajou-instagram:apify~instagram-comment-scraper")).toBe(true);
    expect(store.has("engajou-instagram:apify~instagram-profile-scraper")).toBe(true);
  });
});
