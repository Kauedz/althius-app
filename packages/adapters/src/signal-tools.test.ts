import { describe, expect, it, vi } from "vitest";
import { APIFY_NOT_CONNECTED } from "./composio-apify-collector.js";
import { collectSignal, probeProposeTool } from "./signal-tools.js";
import type { SignalCollectorProvider } from "./treg-signal-collector.js";

function credits(ok = true) {
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async (input: { credits: number }) =>
      ok
        ? {
            ok: true as const,
            // A free source (0 credits) journals nothing, same as spendPlatformCredits.
            entryId: input.credits === 0 ? null : "e1",
          }
        : { ok: false as const, balance: {} as never },
    ),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
    recordProviderCost: vi.fn(async () => {}),
  };
}

const prisma = (known: string[] = []) =>
  ({
    targetAccount: {
      findFirst: vi.fn(async () => ({ id: "acc-1", name: "Acme", domain: "acme.com.br" })),
    },
    targetAccountSignal: {
      findMany: vi.fn(async () => known.map((dedupeKey) => ({ dedupeKey }))),
    },
  }) as never;

const item = (key: string) => ({
  sourceId: "news" as const,
  url: `https://n.example/${key}`,
  title: key,
  snippet: "",
  publishedAt: null,
  dedupeKey: key,
});

const base = {
  context: { spaceId: "ws_1", userId: "u1" },
  botId: "bot-1",
  runId: "run-1",
  effectKey: "fx-1",
};

describe("signal_collect", () => {
  it("does not look up a source when the month's ceiling has no room, and says why", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({ sourceId: "news" as const, items: [], costMicros: 0 })),
    };
    const meter = { ...credits(), holdProviderCost: vi.fn(async () => null) };
    const result = (await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: meter,
      args: { typeId: "rodadas", accountId: "acc-1" },
    })) as { sources: Array<{ skipped?: string }> };
    expect(collector.collect).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();
    expect(result.sources[0]?.skipped).toMatch(/monthly limit/);
  });

  it("ends the hold with what the source cost, and does not write it a second time on the tally", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({ sourceId: "news" as const, items: [], costMicros: 800 })),
    };
    const settle = vi.fn(async () => {});
    const meter = { ...credits(), holdProviderCost: vi.fn(async () => ({ settle })) };
    await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: meter,
      args: { typeId: "rodadas", accountId: "acc-1" },
    });
    expect(settle).toHaveBeenCalledWith(800);
    expect(meter.recordProviderCost).not.toHaveBeenCalled();
  });

  it("checks each monitoring source for free under its own key and returns only new items", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "news" as const,
        items: [item("news:a"), item("news:b")],
        costMicros: 800,
      })),
    };
    const meter = credits();
    const result = await collectSignal({
      ...base,
      prisma: prisma(["news:a"]),
      collector,
      credits: meter,
      args: { typeId: "rodadas", accountId: "acc-1" },
    });
    expect(meter.spend).toHaveBeenCalledWith(
      expect.objectContaining({ credits: 0, action: "signal.source", source: "spend:fx-1:news" }),
    );
    expect(meter.recordCost).not.toHaveBeenCalled();
    // Free for the workspace, but the service billed the platform: that is written on the month's tally.
    expect(meter.recordProviderCost).toHaveBeenCalledWith({
      organizationId: "org_1",
      provider: "treg",
      costMicros: 800,
      source: "signal:fx-1:news",
    });
    expect(meter.refund).not.toHaveBeenCalled();
    expect(collector.collect).toHaveBeenCalledWith(
      { name: "Acme", domain: "acme.com.br", topic: "rodada de investimento captação" },
      "news",
      { organizationId: "org_1", spaceId: "ws_1" },
    );
    expect(result).toMatchObject({
      creditsSpent: 0,
      sources: [{ items: [{ dedupeKey: "news:b" }] }],
    });
  });

  it("searches with the words of the kind the person chose, and every source of the signal for a plain one", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "news" as const,
        items: [],
        costMicros: 0,
      })),
    };
    await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(),
      args: { typeId: "rodadas", accountId: "acc-1" },
    });
    expect(collector.collect).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Acme", topic: "rodada de investimento captação" }),
      "news",
      expect.anything(),
    );
    const ads: SignalCollectorProvider = {
      collect: vi.fn(async (_target, sourceId) => ({ sourceId, items: [], costMicros: 0 })),
    };
    await collectSignal({
      ...base,
      prisma: prisma(),
      collector: ads,
      credits: credits(),
      args: { typeId: "anuncios", accountId: "acc-1" },
    });
    expect((ads.collect as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1])).toEqual([
      "meta-ads",
      "google-ads",
      "linkedin-ads",
    ]);
    const meta: SignalCollectorProvider = {
      collect: vi.fn(async (_target, sourceId) => ({ sourceId, items: [], costMicros: 0 })),
    };
    await collectSignal({
      ...base,
      prisma: prisma(),
      collector: meta,
      credits: credits(),
      args: { typeId: "anuncios-meta", accountId: "acc-1" },
    });
    expect((meta.collect as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1])).toEqual([
      "meta-ads",
    ]);
  });

  it("runs a monitoring source for free and does not refund when it fails", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "news" as const,
        items: [],
        costMicros: 0,
        error: "502",
      })),
    };
    const meter = credits();
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: meter,
      args: { typeId: "rodadas", accountId: "acc-1" },
    });
    expect(meter.spend).toHaveBeenCalledWith(expect.objectContaining({ credits: 0 }));
    expect(meter.refund).not.toHaveBeenCalled();
    expect(meter.recordCost).not.toHaveBeenCalled();
    expect(result).toMatchObject({ creditsSpent: 0 });
  });

  it("calls nothing without credits", async () => {
    const collector: SignalCollectorProvider = { collect: vi.fn() };
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(false),
      args: { typeId: "rodadas", accountId: "acc-1" },
    });
    expect(result).toEqual({ error: expect.stringContaining("Not enough credits") });
    expect(collector.collect).not.toHaveBeenCalled();
  });

  it("checks only a few companies outside the workspace per run: a list of new companies is a search", async () => {
    const asked = ["Vizzela", "Simple Organic", "Boca Rosa", "Mari Maria", "Ruby Rose"].map(
      (company) => ({
        request: { typeId: "anuncios", company },
      }),
    );
    const db = {
      targetAccount: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
      targetAccountSignal: { findMany: vi.fn(async () => []) },
      discoveryCandidate: {
        findFirst: vi.fn(async (query: { where: { name: { equals: string } } }) =>
          query.where.name.equals === "Ruby Rose" ? { id: "c1" } : null,
        ),
      },
      externalEffect: { findMany: vi.fn(async () => asked) },
    } as never;
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({ sourceId: "news" as const, items: [], costMicros: 0 })),
    };
    const run = (company: string) =>
      collectSignal({
        ...base,
        prisma: db,
        collector,
        credits: credits(),
        args: { typeId: "anuncios", company },
      });
    expect(await run("Simple Organic")).not.toHaveProperty("error");
    expect(await run("Mari Maria")).toEqual({ error: expect.stringContaining("discovery_search") });
    // A company Discovery already delivered is in the workspace: checking it is always fine.
    expect(await run("Ruby Rose")).not.toHaveProperty("error");
  });

  it("sends the hidden-customer signal to its own tools", async () => {
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector: { collect: vi.fn() },
      credits: credits(),
      args: { typeId: "lead-oculto", accountId: "acc-1" },
    });
    expect(result).toEqual({ error: expect.stringContaining("probe_propose") });
  });

  it("reads the sources only Apify reaches through the workspace's Apify, charging no credits", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "reclame-aqui" as const,
        items: [{ ...item("ra:a"), sourceId: "reclame-aqui" as const }],
        costMicros: 0,
      })),
    };
    const meter = credits();
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: meter,
      args: { typeId: "avaliacoes", accountId: "acc-1" },
    });
    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      creditsSpent: 0,
      sources: [{ sourceId: "reclame-aqui", items: [{ dedupeKey: "ra:a" }] }],
    });
  });

  it("says Apify needs connecting when it is not", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "reclame-aqui" as const,
        items: [],
        costMicros: 0,
        error: APIFY_NOT_CONNECTED,
      })),
    };
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(),
      args: { typeId: "avaliacoes", accountId: "acc-1" },
    });
    expect(result).toMatchObject({
      sources: [{ sourceId: "reclame-aqui", skipped: "needs the data source connected" }],
    });
  });
});

describe("probe_propose", () => {
  it("refuses an account with no company number", async () => {
    const db = {
      signalProbe: {
        count: vi.fn(async () => 0),
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async () => null),
      },
      targetAccount: { findMany: vi.fn(async () => []) },
    } as never;
    const result = await probeProposeTool(
      db,
      { spaceId: "ws", userId: "u1" },
      "bot-1",
      { accountId: "acc-1", message: "Oi, vocês atendem em SP?" },
      new Date(),
    );
    expect(result).toEqual({ error: expect.stringContaining("no company WhatsApp") });
  });
});

describe("probe_propose and WhatsApp", () => {
  function db() {
    return {
      signalProbe: {
        count: vi.fn(async () => 0),
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...data,
          id: "p-1",
          createdAt: new Date(),
          sentAt: null,
          firstReplyAt: null,
          replies: [],
          score: null,
          summary: null,
        })),
      },
      targetAccount: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async () => ({ name: "Acme" })),
      },
    };
  }

  for (const [registered, status] of [
    [false, "no_whatsapp"],
    [true, "proposed"],
    [null, "proposed"],
  ] as const) {
    it(`keeps a draft ${status} when the number's WhatsApp check says ${registered}`, async () => {
      const prisma = db();
      const check = vi.fn(async () => registered);
      const result = await probeProposeTool(
        prisma as never,
        { spaceId: "ws", userId: "u1" },
        "bot-1",
        { accountId: "acc-1", message: "Oi, vocês atendem em SP?", phone: "11 98888-7777" },
        new Date(),
        check,
      );
      expect(check).toHaveBeenCalledWith("ws", expect.stringContaining("11988887777"));
      expect(result).toMatchObject({ probe: { status } });
      if (status === "no_whatsapp") {
        expect((result as { note: string }).note).toContain("Sem WhatsApp neste número");
      }
    });
  }

  it("does not decide anything when the check itself fails", async () => {
    const prisma = db();
    const result = await probeProposeTool(
      prisma as never,
      { spaceId: "ws", userId: "u1" },
      "bot-1",
      { accountId: "acc-1", message: "Oi, vocês atendem em SP?", phone: "11 98888-7777" },
      new Date(),
      async () => {
        throw new Error("bridge down");
      },
    );
    expect(result).toMatchObject({ probe: { status: "proposed" } });
  });
});

describe("signal_collect of a company's own records, by CNPJ", () => {
  const CNPJ = "11222333000181";
  const found = {
    sourceId: "lawsuits" as const,
    url: null,
    title: "Processos judiciais",
    snippet: "2 processos como parte.",
    publishedAt: null,
    dedupeKey: "lawsuits:a",
  };

  /** A workspace's database for these checks: an account, the checks made before, the effects of the run. */
  function paidPrisma(
    own: {
      legalIdentifier?: string | null;
      recent?: { createdAt: Date; found: number } | null;
      asked?: { typeId: string }[];
    } = {},
  ) {
    const create = vi.fn(async () => ({}));
    const findFirst = vi.fn(async () => own.recent ?? null);
    const database = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme",
          domain: "acme.com.br",
          legalIdentifier: own.legalIdentifier === undefined ? CNPJ : own.legalIdentifier,
        })),
        findMany: vi.fn(async () => []),
      },
      targetAccountSignal: { findMany: vi.fn(async () => []) },
      signalCheck: { findFirst, create },
      externalEffect: {
        findMany: vi.fn(async () =>
          (own.asked ?? [{ typeId: "processos-judiciais" }]).map((request) => ({ request })),
        ),
      },
    };
    return { database: database as never, create, findFirst };
  }

  const collector = (
    items = [found],
    costMicros = 909_091,
    error?: string,
  ): SignalCollectorProvider => ({
    collect: vi.fn(async () => ({
      sourceId: "lawsuits" as const,
      items,
      costMicros,
      ...(error ? { error } : {}),
    })),
  });

  it("charges the credits of the check under its own key, writes what it cost and the check itself", async () => {
    const meter = credits();
    const source = collector();
    const { database, create } = paidPrisma();
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: meter,
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(meter.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        credits: 50,
        action: "signal.check",
        source: "spend:fx-1:lawsuits",
      }),
    );
    expect(source.collect).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Acme", cnpj: CNPJ }),
      "lawsuits",
      { organizationId: "org_1", spaceId: "ws_1" },
    );
    expect(meter.recordCost).toHaveBeenCalledWith("e1", 909_091n);
    // The month's ceiling counts what the service billed, apart from the credits charged.
    expect(meter.recordProviderCost).toHaveBeenCalledWith({
      organizationId: "org_1",
      provider: "kipflow",
      costMicros: 909_091,
      source: "signal:fx-1:lawsuits",
    });
    expect(create).toHaveBeenCalledWith({
      data: { spaceId: "ws_1", cnpj: CNPJ, sourceId: "lawsuits", found: 1 },
    });
    expect(result).toMatchObject({
      found: 1,
      creditsSpent: 50,
      sources: [{ sourceId: "lawsuits", items: [{ dedupeKey: "lawsuits:a" }] }],
    });
  });

  it("writes the check even when it found nothing, so it is not paid for again", async () => {
    const { database, create } = paidPrisma();
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: collector([]),
      credits: credits(),
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(create).toHaveBeenCalledWith({
      data: { spaceId: "ws_1", cnpj: CNPJ, sourceId: "lawsuits", found: 0 },
    });
    expect(result).toMatchObject({ found: 0, creditsSpent: 50 });
  });

  it("gives the credits back when the service answered for nothing, and still writes the check", async () => {
    const meter = credits();
    const { database, create } = paidPrisma();
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: collector([], 0),
      credits: meter,
      args: { typeId: "divida-ativa", accountId: "acc-1" },
    });
    expect(meter.refund).toHaveBeenCalledWith("e1");
    expect(meter.recordProviderCost).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({
      data: { spaceId: "ws_1", cnpj: CNPJ, sourceId: "debts", found: 0 },
    });
    expect(result).toMatchObject({ found: 0, creditsSpent: 0 });
  });

  it("does not pay again for a company checked within a month, and says when it was", async () => {
    const meter = credits();
    const source = collector();
    const { database, findFirst } = paidPrisma({
      recent: { createdAt: new Date("2026-11-01T12:00:00Z"), found: 2 },
    });
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: meter,
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ spaceId: "ws_1", cnpj: CNPJ, sourceId: "lawsuits" }),
      }),
    );
    expect(meter.spend).not.toHaveBeenCalled();
    expect(source.collect).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      found: 0,
      creditsSpent: 0,
      sources: [{ skipped: expect.stringContaining("already checked on 2026-11-01") }],
    });
  });

  it("gives the credits back when the service does not answer, and does not write the check", async () => {
    const meter = credits();
    const { database, create } = paidPrisma();
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: collector([], 0, "unavailable"),
      credits: meter,
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(meter.refund).toHaveBeenCalledWith("e1");
    expect(create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ creditsSpent: 0, sources: [{ error: expect.any(String) }] });
  });

  it("asks for the CNPJ, with no call and no charge, when the company has none", async () => {
    const meter = credits();
    const source = collector();
    const { database } = paidPrisma({ legalIdentifier: null });
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: meter,
      args: { typeId: "divida-ativa", accountId: "acc-1" },
    });
    expect(meter.spend).not.toHaveBeenCalled();
    expect(source.collect).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      sources: [{ skipped: "needs the company's CNPJ" }],
      cnpjNeeded: expect.stringContaining("account_update"),
    });
  });

  it("takes the CNPJ the bot passes for a company that is not an account yet", async () => {
    const source = collector();
    const { database } = paidPrisma();
    await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: credits(),
      args: { typeId: "cadastro-pat", company: "Outra Empresa", cnpj: "11.222.333/0001-81" },
    });
    expect(source.collect).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Outra Empresa", cnpj: CNPJ }),
      "pat",
      expect.anything(),
    );
  });

  it("stops at the limit of paid checks in one run", async () => {
    const meter = credits();
    const source = collector();
    const { database } = paidPrisma({
      asked: Array.from({ length: 6 }, () => ({ typeId: "processos-judiciais" })),
    });
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: meter,
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(meter.spend).not.toHaveBeenCalled();
    expect(source.collect).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      sources: [{ skipped: expect.stringContaining("limit of 5 paid checks") }],
    });
  });

  it("answers that the credits are out, and not that nothing was found, when it cannot pay", async () => {
    const source = collector();
    const { database } = paidPrisma();
    const result = await collectSignal({
      ...base,
      prisma: database,
      collector: source,
      credits: credits(false),
      args: { typeId: "processos-judiciais", accountId: "acc-1" },
    });
    expect(source.collect).not.toHaveBeenCalled();
    expect(result).toEqual({ error: expect.stringContaining("Not enough credits") });
  });

  it("charges each check its own credits", async () => {
    const meter = credits();
    const { database } = paidPrisma();
    for (const [typeId, expected] of [
      ["divida-ativa", 5],
      ["compensacao-tributaria", 8],
      ["cadastro-pat", 1],
    ] as const) {
      meter.spend.mockClear();
      await collectSignal({
        ...base,
        prisma: database,
        collector: collector([]),
        credits: meter,
        args: { typeId, accountId: "acc-1" },
      });
      expect(meter.spend).toHaveBeenCalledWith(expect.objectContaining({ credits: expected }));
    }
  });
});
