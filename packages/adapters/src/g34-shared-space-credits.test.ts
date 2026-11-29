import { getPlatformCredits, refundPlatformCredits, spendPlatformCredits } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { reserveDiscoveryCredits, settleDiscoveryCredits } from "./discovery-credits.js";
import type { DiscoveryProvider } from "./discovery-provider.js";
import { discoverySearch } from "./discovery-search-tool.js";
import { platformCreditsOf } from "./enrichment-credits.js";

/**
 * In-memory Prisma double backed by the real `spendPlatformCredits`,
 * `refundPlatformCredits`, and `getPlatformCredits` ledger logic so G34 tests
 * verify multi-user shared balance per spaceId / organizationId end-to-end.
 */
function createSharedLedgerPrisma(
  spaces: Record<string, string>,
  allowances: Record<string, number>,
) {
  type Entry = {
    id: string;
    organizationId: string;
    kind: "spend" | "refund" | "grant";
    credits: number;
    topupCredits: number;
    action: string | null;
    spaceId: string | null;
    userId: string | null;
    botId: string | null;
    runId: string | null;
    source: string | null;
    createdAt: Date;
  };
  const entries: Entry[] = [];
  const accounts = new Map<string, { organizationId: string; monthlyAllowance: number }>();
  for (const [orgId, monthlyAllowance] of Object.entries(allowances)) {
    accounts.set(orgId, { organizationId: orgId, monthlyAllowance });
  }
  let seq = 0;

  const db = {
    space: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const organizationId = spaces[where.id];
        if (!organizationId) throw new Error(`Unknown space ${where.id}`);
        return { organizationId };
      }),
    },
    platformCreditAccount: {
      findUnique: vi.fn(async ({ where }: { where: { organizationId: string } }) => {
        return accounts.get(where.organizationId) ?? null;
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
        }: {
          where: { organizationId: string };
          create: { organizationId: string; monthlyAllowance?: number };
        }) => {
          let row = accounts.get(where.organizationId);
          if (!row) {
            row = {
              organizationId: create.organizationId,
              monthlyAllowance: create.monthlyAllowance ?? 100,
            };
            accounts.set(where.organizationId, row);
          }
          return row;
        },
      ),
    },
    platformCreditEntry: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; source?: string } }) => {
        if (where.id) return entries.find((e) => e.id === where.id) ?? null;
        if (where.source) return entries.find((e) => e.source === where.source) ?? null;
        return null;
      }),
      create: vi.fn(async ({ data }: { data: Omit<Entry, "id"> }) => {
        if (data.source && entries.some((e) => e.source === data.source)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        seq += 1;
        const row: Entry = {
          id: `entry-${seq}`,
          organizationId: data.organizationId,
          kind: data.kind,
          credits: data.credits,
          topupCredits: data.topupCredits ?? 0,
          action: data.action ?? null,
          spaceId: data.spaceId ?? null,
          userId: data.userId ?? null,
          botId: data.botId ?? null,
          runId: data.runId ?? null,
          source: data.source ?? null,
          createdAt: data.createdAt,
        };
        entries.push(row);
        return row;
      }),
      updateMany: vi.fn(
        async ({ where, data }: { where: { id: string }; data: { source?: string } }) => {
          const entry = entries.find((e) => e.id === where.id);
          if (entry && data.source !== undefined) entry.source = data.source;
          return { count: entry ? 1 : 0 };
        },
      ),
      groupBy: vi.fn(
        async ({ where }: { where: { organizationId: string; createdAt?: { gte: Date } } }) => {
          const matching = entries.filter(
            (e) =>
              e.organizationId === where.organizationId &&
              (!where.createdAt || e.createdAt >= where.createdAt.gte),
          );
          const byKind = new Map<string, { credits: number; topupCredits: number }>();
          for (const e of matching) {
            const cur = byKind.get(e.kind) ?? { credits: 0, topupCredits: 0 };
            cur.credits += e.credits;
            cur.topupCredits += e.topupCredits;
            byKind.set(e.kind, cur);
          }
          return [...byKind.entries()].map(([kind, _sum]) => ({ kind, _sum }));
        },
      ),
    },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async <T>(fn: (tx: unknown) => Promise<T>) => fn(db)),
    // Tables touched by discoverySearch
    targetAccount: { findFirst: vi.fn(async () => null) },
    discoveryExclusion: { findFirst: vi.fn(async () => null) },
    discoveryCandidate: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `cand-${Math.random()}`,
        status: "new",
        location: null,
        accountId: null,
        legalIdentifier: null,
        createdByBotId: null,
        createdByUserId: null,
        createdAt: new Date(),
        ...data,
      })),
    },
    targetAccountSignal: { create: vi.fn(async () => ({})) },
    discoveryRound: { findUnique: vi.fn(async () => null) },
  };

  return { prisma: db as never, entries };
}

describe("G34 — créditos de descoberta compartilhados por espaço multiusuário", () => {
  it("dois usuários distintos no mesmo spaceId consomem e liquidam do mesmo saldo compartilhado", async () => {
    const { prisma, entries } = createSharedLedgerPrisma(
      { "space-team-a": "org-a", "space-team-b": "org-b" },
      { "org-a": 10, "org-b": 10 },
    );
    const credits = platformCreditsOf(prisma);
    const now = new Date();

    // Usuário A reserva 6 e recebe 4 (2 devolvidos -> gasto líquido = 4, saldo = 6)
    const rA = await reserveDiscoveryCredits(credits, {
      spaceId: "space-team-a",
      requested: 6,
      source: "disc:user-a:1",
      userId: "user-a",
      botId: "bot-orb-a",
    });
    expect(rA.ok).toBe(true);
    if (!rA.ok) return;
    const sA = await settleDiscoveryCredits(credits, rA.reservation, 4);
    expect(sA).toEqual({ charged: 4, refunded: 2 });

    // Usuário B no mesmo spaceId vê o saldo já reduzido para 6 (não 10)
    const afterA = await getPlatformCredits(prisma, "org-a", now);
    expect(afterA.balance.total).toBe(6);

    // Usuário B pede 7 -> a reserva é parcial: só os 6 que o pool compartilhado tem
    const rBTooBig = await reserveDiscoveryCredits(credits, {
      spaceId: "space-team-a",
      requested: 7,
      source: "disc:user-b:too-big",
      userId: "user-b",
      botId: "bot-orb-a",
    });
    expect(rBTooBig.ok).toBe(true);
    if (!rBTooBig.ok) return;
    expect(rBTooBig.reservation).toMatchObject({ requested: 6, asked: 7, limited: true });
    // Nada entregue: a reserva inteira volta para o pool antes de B pedir de novo
    await settleDiscoveryCredits(credits, rBTooBig.reservation, 0);

    // Usuário B reserva 5 e recebe 5 -> saldo compartilhado cai para 1
    const rB = await reserveDiscoveryCredits(credits, {
      spaceId: "space-team-a",
      requested: 5,
      source: "disc:user-b:ok",
      userId: "user-b",
      botId: "bot-orb-a",
    });
    expect(rB.ok).toBe(true);
    if (!rB.ok) return;
    await settleDiscoveryCredits(credits, rB.reservation, 5);

    const afterB = await getPlatformCredits(prisma, "org-a", now);
    expect(afterB.balance.total).toBe(1);

    // Trilha de auditoria preserva o userId de cada membro no mesmo organizationId/spaceId
    const settledUsers = entries
      .filter((e) => e.kind === "spend" && e.organizationId === "org-a")
      .map((e) => e.userId);
    expect(settledUsers).toContain("user-a");
    expect(settledUsers).toContain("user-b");

    // Isolamento multi-tenant: space-team-b (org-b) continua intacto com 10 créditos
    const otherSpaceBalance = await getPlatformCredits(prisma, "org-b", now);
    expect(otherSpaceBalance.balance.total).toBe(10);
  });

  it("discoverySearch por dois membros do mesmo espaço deduz do mesmo pool compartilhado", async () => {
    const { prisma } = createSharedLedgerPrisma({ "space-team-a": "org-a" }, { "org-a": 10 });
    const credits = platformCreditsOf(prisma);
    const provider: DiscoveryProvider = {
      search: vi.fn(async () => [
        { name: "Alpha Log", domain: "alphalog.com.br" },
        { name: "Beta Cargo", domain: "betacargo.com.br" },
        { name: "Gamma Transp", domain: "gammatransp.com.br" },
      ]),
    };

    const run1 = await discoverySearch(
      { prisma, provider, credits },
      { spaceId: "space-team-a", exactCount: 3, userId: "member-1", botId: "bot-orb-a" },
    );
    expect(run1.found).toBe(3);

    const run2 = await discoverySearch(
      { prisma, provider, credits },
      { spaceId: "space-team-a", exactCount: 3, userId: "member-2", botId: "bot-orb-a" },
    );
    expect(run2.found).toBe(3);

    // 10 iniciais - 3 (member-1) - 3 (member-2) = 4 restantes no pool do espaço
    const balance = await getPlatformCredits(prisma, "org-a", new Date());
    expect(balance.balance.total).toBe(4);
  });

  it("estorno via refundPlatformCredits devolve ao pool compartilhado do espaço", async () => {
    const { prisma } = createSharedLedgerPrisma({ "space-team-a": "org-a" }, { "org-a": 5 });
    const now = new Date();
    const spent = await spendPlatformCredits(
      prisma,
      {
        organizationId: "org-a",
        spaceId: "space-team-a",
        userId: "user-a",
        credits: 4,
        action: "discovery.search",
        source: "disc:refund-test",
      },
      now,
    );
    expect(spent.ok).toBe(true);
    if (!spent.ok || !spent.entryId) return;

    await refundPlatformCredits(prisma, spent.entryId);

    // Usuário B volta a conseguir gastar 5 porque o estorno recompôs o pool do espaço
    const spentByB = await spendPlatformCredits(
      prisma,
      {
        organizationId: "org-a",
        spaceId: "space-team-a",
        userId: "user-b",
        credits: 5,
        action: "discovery.search",
        source: "disc:refund-test-b",
      },
      now,
    );
    expect(spentByB.ok).toBe(true);
  });
});
