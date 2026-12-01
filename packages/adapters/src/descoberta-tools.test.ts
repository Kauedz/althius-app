import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => ({
  accountCnpjRoots: vi.fn(),
  addCandidate: vi.fn(),
  addReceitaDetailsToAccount: vi.fn(),
  countDescoberta: vi.fn(),
  getPlatformCredits: vi.fn(),
  isLgpdCovered: vi.fn(),
  knownCnpjRoots: vi.fn(),
  memberCreditAllowance: vi.fn(),
  refundPlatformCredits: vi.fn(),
  searchDescoberta: vi.fn(),
  sendCandidateToAccounts: vi.fn(),
  spendPlatformCredits: vi.fn(),
}));

vi.mock("@althius/db", async () => {
  const actual = await vi.importActual<typeof import("@althius/db")>("@althius/db");
  return {
    ...actual,
    ...dbMocks,
  };
});

import {
  buildAppViewLink,
  creditsBalanceTool,
  descobertaAddToAccountsTool,
  descobertaEstimateTool,
  descobertaSearchTool,
  encodeDescobertaUrlFilters,
  parseDescobertaFiltersFromArgs,
} from "./descoberta-tools.js";

function fakeCompany(overrides: Record<string, unknown> = {}) {
  return {
    cnpj: "12345678000195",
    root: "12345678",
    legalName: "OPAH IT CONSULTING LTDA",
    tradeName: "Opah IT",
    cnae: "6201501",
    cnaeText: "Desenvolvimento de programas de computador sob encomenda",
    size: "demais",
    capital: 500_000,
    city: "São Paulo",
    state: "SP",
    street: "Av Paulista",
    number: "1000",
    district: "Bela Vista",
    postalCode: "01310100",
    openedAt: "2018-04-10",
    website: "https://opah.com.br",
    phone: "1133334444",
    email: "contato@opah.com.br",
    latitude: -23.56,
    longitude: -46.65,
    inAccounts: false,
    ...overrides,
  };
}

function makePrisma() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ lock: "1" }]),
  };
  return {
    space: {
      findUnique: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
    },
    $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.accountCnpjRoots.mockResolvedValue([]);
  dbMocks.knownCnpjRoots.mockResolvedValue([]);
  dbMocks.getPlatformCredits.mockResolvedValue({
    balance: { total: 250, monthlyRemaining: 200, topup: 50 },
    monthlyAllowance: 500,
    resetsAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  dbMocks.memberCreditAllowance.mockResolvedValue({
    limit: 100,
    used: 20,
    remaining: 80,
    role: "owner",
  });
});

describe("descoberta-tools", () => {
  it("parses canonical filters and pt-BR convenience aliases cleanly", () => {
    const parsed = parseDescobertaFiltersFromArgs({
      uf: ["SP", "RJ"],
      cnae: "6201-5/01",
      porte: ["demais"],
      municipio: "São Paulo",
      texto: "Opah",
    });
    expect("error" in parsed).toBe(false);
    if (!("error" in parsed)) {
      expect(parsed.filters.states).toEqual(["SP", "RJ"]);
      expect(parsed.filters.cnaes).toEqual(["6201501"]);
      expect(parsed.filters.sizes).toEqual(["demais"]);
      expect(parsed.filters.city).toBe("São Paulo");
      expect(parsed.filters.query).toBe("Opah");
    }
  });

  it("searches the Receita base for 0 credits, returns total + sample, and guides on large totals", async () => {
    dbMocks.searchDescoberta.mockResolvedValue({ items: [fakeCompany()], nextCursor: null });
    dbMocks.countDescoberta.mockResolvedValue({ total: 48_200, exact: true });

    const res = await descobertaSearchTool(
      { prisma: makePrisma() },
      { spaceId: "space-1", args: { states: ["SP"], cnaes: ["6201501"], limit: 5 } },
    );

    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.total).toBe(48_200);
      expect(res.sample).toHaveLength(1);
      expect(res.sample[0]?.name).toBe("Opah IT");
      expect(res.creditsAvailable).toBe(250);
      expect(res.creditsPerCompany).toBe(1);
      expect(res.guidance).toContain("open_app_view");
    }
    expect(dbMocks.spendPlatformCredits).not.toHaveBeenCalled();
  });

  it("estimates import credit cost and detects member/workspace shortfall", async () => {
    dbMocks.countDescoberta.mockResolvedValue({ total: 120, exact: true });
    const ok = await descobertaEstimateTool(
      { prisma: makePrisma() },
      { spaceId: "space-1", userId: "user-1", args: { quantity: 10, filters: { state: "SP" } } },
    );
    expect("error" in ok).toBe(false);
    if (!("error" in ok)) {
      expect(ok.creditsRequired).toBe(10);
      expect(ok.canAfford).toBe(true);
      expect(ok.eligibleCount).toBe(120);
    }

    dbMocks.memberCreditAllowance.mockResolvedValueOnce({
      limit: 10,
      used: 6,
      remaining: 4,
      role: "member",
    });
    const short = await descobertaEstimateTool(
      { prisma: makePrisma() },
      { spaceId: "space-1", userId: "user-1", args: { quantity: 10 } },
    );
    expect("error" in short).toBe(false);
    if (!("error" in short)) {
      expect(short.canAfford).toBe(false);
      expect(short.shortfallReason).toContain("4 credits left");
    }
  });

  it("returns workspace and member credits via creditsBalanceTool", async () => {
    const res = await creditsBalanceTool(
      { prisma: makePrisma() },
      { spaceId: "space-1", userId: "user-1" },
    );
    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.total).toBe(250);
      expect(res.monthlyRemaining).toBe(200);
      expect(res.topUpRemaining).toBe(50);
      expect(res.memberRemaining).toBe(80);
    }
  });

  it("blocks descobertaAddToAccountsTool when LGPD term was not accepted", async () => {
    dbMocks.isLgpdCovered.mockResolvedValue(false);
    const res = await descobertaAddToAccountsTool(
      { prisma: makePrisma() },
      {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        runId: "run-1",
        args: { quantity: 5, filters: { state: "SP" } },
      },
    );
    expect("error" in res).toBe(true);
    expect(dbMocks.spendPlatformCredits).not.toHaveBeenCalled();
  });

  it("imports new companies, skips accounts already owned, and refunds on failure", async () => {
    dbMocks.isLgpdCovered.mockResolvedValue(true);
    dbMocks.accountCnpjRoots.mockResolvedValue(["99999999"]);
    dbMocks.searchDescoberta.mockResolvedValue({
      items: [
        fakeCompany({ cnpj: "99999999000100", root: "99999999", tradeName: "Já Existe" }),
        fakeCompany({ cnpj: "12345678000195", root: "12345678", tradeName: "Opah IT" }),
        fakeCompany({ cnpj: "22334455000188", root: "22334455", tradeName: "Falha Import" }),
      ],
      nextCursor: null,
    });
    dbMocks.spendPlatformCredits
      .mockResolvedValueOnce({ ok: true, entryId: "entry-1", reused: false })
      .mockResolvedValueOnce({ ok: true, entryId: "entry-2", reused: false });
    dbMocks.addCandidate
      .mockResolvedValueOnce({ result: "added", candidate: { id: "cand-1" } })
      .mockResolvedValueOnce({ error: "invalid" });
    dbMocks.sendCandidateToAccounts.mockResolvedValueOnce({
      ok: true,
      value: { accountId: "acc-1" },
    });
    dbMocks.addReceitaDetailsToAccount.mockResolvedValue(undefined);
    const onAccountChange = vi.fn().mockResolvedValue(undefined);

    const res = await descobertaAddToAccountsTool(
      { prisma: makePrisma(), onAccountChange },
      {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        runId: "run-1",
        args: { quantity: 5, filters: { state: "SP" } },
      },
    );

    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.added).toBe(1);
      expect(res.alreadyInAccounts).toBe(1);
      expect(res.skipped).toBe(1);
      expect(res.creditsSpent).toBe(1);
      expect(res.addedAccounts).toEqual([
        { accountId: "acc-1", cnpj: "12345678000195", name: "Opah IT" },
      ]);
    }
    expect(dbMocks.refundPlatformCredits).toHaveBeenCalledWith(expect.anything(), "entry-2");
    expect(onAccountChange).toHaveBeenCalledWith("space-1");
  });

  it("builds safe filtered app_link blocks for descoberta and account views", () => {
    const link = buildAppViewLink({
      view: "descoberta",
      label: "Abrir TI em SP",
      summary: "CNAE 6201501 · SP",
      subtab: "empresas",
      filters: { states: ["SP"], cnaes: ["6201501"] },
    });
    expect("error" in link).toBe(false);
    if (!("error" in link)) {
      expect(link.block.kind).toBe("app_link");
      expect(link.block.path).toContain("/app/contas?");
      const url = new URL(`https://althius.local${link.block.path}`);
      expect(url.searchParams.get("subtab")).toBe("empresas");
      const raw = url.searchParams.get("f");
      expect(raw).toBeTruthy();
      const decoded = JSON.parse(Buffer.from(raw ?? "", "base64url").toString("utf8"));
      expect(decoded).toEqual({ states: ["SP"], cnaes: ["6201501"] });
      const reencoded = encodeDescobertaUrlFilters(decoded);
      expect(JSON.parse(Buffer.from(reencoded, "base64url").toString("utf8"))).toEqual(decoded);
    }

    const badAccount = buildAppViewLink({ view: "account", accountId: "../evil" });
    expect("error" in badAccount).toBe(true);

    const goodAccount = buildAppViewLink({ view: "account", accountId: "acc_12345" });
    expect("error" in goodAccount).toBe(false);
    if (!("error" in goodAccount)) {
      expect(goodAccount.block.path).toBe("/app/contas/acc_12345");
    }
  });
});
