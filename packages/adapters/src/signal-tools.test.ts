import { describe, expect, it, vi } from "vitest";
import { collectSignal, probeProposeTool } from "./signal-tools.js";
import type { SignalCollectorProvider } from "./treg-signal-collector.js";

function credits(ok = true) {
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async () =>
      ok ? { ok: true as const, entryId: "e1" } : { ok: false as const, balance: {} as never },
    ),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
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
  it("charges each source checked under its own key and returns only new items", async () => {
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
      expect.objectContaining({ credits: 1, action: "signal.source", source: "spend:fx-1:news" }),
    );
    expect(meter.recordCost).toHaveBeenCalledWith("e1", 800n);
    expect(meter.refund).not.toHaveBeenCalled();
    expect(collector.collect).toHaveBeenCalledWith(
      { name: "Acme", domain: "acme.com.br" },
      "news",
      { organizationId: "org_1", spaceId: "ws_1" },
    );
    expect(result).toMatchObject({
      creditsSpent: 1,
      sources: [{ items: [{ dedupeKey: "news:b" }] }],
    });
  });

  it("gives the credit back when a source fails", async () => {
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
    expect(meter.refund).toHaveBeenCalledWith("e1");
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
