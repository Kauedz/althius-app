import { describe, expect, it, vi } from "vitest";
import { APIFY_NOT_CONNECTED } from "./composio-apify-collector.js";
import { collectSignal, SIGNALS_ONLY_ACCOUNTS } from "./signal-tools.js";
import type { SignalCollectorProvider, SignalEvidence } from "./treg-signal-collector.js";

/**
 * Regression for a real conversation: "busque vaga de BDR na Info 24 horas" was answered "não consegui
 * verificar", and "use o Apify conectado" was answered "não consegui confirmar". When the platform's source came
 * back empty nothing else was tried. Signals are checked only on the companies in Minhas contas, so the company
 * is an account here; a name that is not one is turned away.
 */

function credits() {
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async (_input: { credits: number; source: string }) => ({
      ok: true as const,
      entryId: "entry-1",
    })),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

/** A workspace whose accounts include Info 24 horas. */
const prisma = (accounts = [{ id: "acc-9", name: "Info 24 horas", domain: null }]) =>
  ({
    targetAccount: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => accounts),
    },
    targetAccountSignal: { findMany: vi.fn(async () => []) },
  }) as never;

const opening = (key: string, title: string): SignalEvidence => ({
  sourceId: "linkedin-jobs",
  url: `https://jobs.example/${key}`,
  title,
  snippet: "",
  publishedAt: null,
  dedupeKey: key,
});

const base = {
  context: { spaceId: "ws_1", userId: "u1" },
  botId: "bot-1",
  runId: "run-1",
  effectKey: "fx-1",
  args: { typeId: "abertura-de-vagas", company: "Info 24 horas", topic: "BDR" },
};

describe("job openings at a company the person names", () => {
  it("finds the openings through the platform's source for the account", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "linkedin-jobs" as const,
        items: [opening("j1", "BDR Pleno"), opening("j2", "BDR Júnior")],
        costMicros: 900,
      })),
    };
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(),
    });
    expect(collector.collect).toHaveBeenCalledTimes(1);
    expect(collector.collect).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Info 24 horas", topic: "BDR" }),
      "linkedin-jobs",
      expect.anything(),
    );
    expect(result).toMatchObject({
      account: { id: "acc-9", name: "Info 24 horas" },
      found: 2,
      sources: [
        { sourceId: "linkedin-jobs", items: [{ title: "BDR Pleno" }, { title: "BDR Júnior" }] },
      ],
    });
    expect(result).not.toHaveProperty("error");
    expect((result as { next: string }).next).toContain("signal_add");
  });

  it("tries the workspace's connected source when the platform's finds nothing", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async (_target, source) =>
        source === "gupy-jobs"
          ? { sourceId: source, items: [opening("g1", "BDR")], costMicros: 0 }
          : { sourceId: source, items: [], costMicros: 300 },
      ),
    };
    const result = await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(),
    });
    expect(vi.mocked(collector.collect).mock.calls.map((call) => call[1])).toEqual([
      "linkedin-jobs",
      "gupy-jobs",
    ]);
    expect(result).toMatchObject({ found: 1 });
    expect(result).not.toHaveProperty("connect");
  });

  it("does not spend the workspace's connected source when the platform already found openings", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "linkedin-jobs" as const,
        items: [opening("j1", "BDR")],
        costMicros: 300,
      })),
    };
    await collectSignal({ ...base, prisma: prisma(), collector, credits: credits() });
    expect(vi.mocked(collector.collect).mock.calls.map((call) => call[1])).toEqual([
      "linkedin-jobs",
    ]);
  });

  it("with the connected app disconnected, tries the platform and then says how to see more", async () => {
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async (_target, source) =>
        source === "gupy-jobs"
          ? { sourceId: source, items: [], costMicros: 0, error: APIFY_NOT_CONNECTED }
          : { sourceId: source, items: [], costMicros: 300 },
      ),
    };
    const result = (await collectSignal({
      ...base,
      prisma: prisma(),
      collector,
      credits: credits(),
    })) as { found: number; connect?: string; next: string };
    // The platform was tried first, the workspace's app after it.
    expect(vi.mocked(collector.collect).mock.calls.map((call) => call[1])).toEqual([
      "linkedin-jobs",
      "gupy-jobs",
    ]);
    expect(result).not.toHaveProperty("error");
    expect(result.found).toBe(0);
    expect(result.connect).toBe("apify");
    // The bot is told to say what was checked and to offer the connection, never a bare failure.
    expect(result.next).toContain("Settings → Connectors");
    expect(result.next).toContain("never that you could not verify");
    expect(result.next).toContain("Info 24 horas");
  });

  it("turns away a company that is not one of the accounts, without checking or charging anything", async () => {
    const collector: SignalCollectorProvider = { collect: vi.fn() };
    const meter = credits();
    const result = await collectSignal({
      ...base,
      prisma: prisma([{ id: "acc-1", name: "Informática Sul", domain: null }]),
      collector,
      credits: meter,
    });
    expect(result).toEqual({ error: SIGNALS_ONLY_ACCOUNTS });
    expect(collector.collect).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("charges the account's one credit and still tries the next source when the platform's source fails", async () => {
    const meter = credits();
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async (_target, source) =>
        source === "gupy-jobs"
          ? { sourceId: source, items: [opening("g1", "BDR")], costMicros: 0 }
          : { sourceId: source, items: [], costMicros: 0, error: "payment_required" },
      ),
    };
    const result = await collectSignal({ ...base, prisma: prisma(), collector, credits: meter });
    // The failed source is given back; the run's one credit for the account stands because something was found.
    expect(meter.refund).toHaveBeenCalledWith("entry-1");
    expect(result).toMatchObject({ found: 1, creditsSpent: 1 });
  });

  it("uses the account when the name the person gave is one, whatever the accents or case", async () => {
    const db = {
      targetAccount: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => [
          { id: "acc-1", name: "Info 24 Horas", domain: "info24horas.com.br" },
        ]),
      },
      targetAccountSignal: { findMany: vi.fn(async () => [{ dedupeKey: "j1" }]) },
    };
    const collector: SignalCollectorProvider = {
      collect: vi.fn(async () => ({
        sourceId: "linkedin-jobs" as const,
        items: [opening("j1", "BDR"), opening("j2", "SDR")],
        costMicros: 300,
      })),
    };
    const result = await collectSignal({
      ...base,
      args: { ...base.args, company: "info 24 HORAS" },
      prisma: db as never,
      collector,
      credits: credits(),
    });
    expect(result).toMatchObject({
      account: { id: "acc-1", name: "Info 24 Horas" },
      found: 1,
      sources: [{ items: [{ dedupeKey: "j2" }] }],
    });
    expect((result as { next: string }).next).toContain("signal_add");
  });

  it("asks for a company when it is given neither an account nor a name", async () => {
    const collector: SignalCollectorProvider = { collect: vi.fn() };
    const result = await collectSignal({
      ...base,
      args: { typeId: "abertura-de-vagas" },
      prisma: prisma(),
      collector,
      credits: credits(),
    });
    expect(result).toEqual({ error: "Pass accountId or the company's name." });
    expect(collector.collect).not.toHaveBeenCalled();
  });
});
