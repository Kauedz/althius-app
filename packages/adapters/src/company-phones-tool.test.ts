import { COMPANY_PHONE_CREDITS } from "@althius/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => ({
  contacts: [] as Array<Record<string, unknown>>,
  handles: [] as Array<Record<string, unknown>>,
  checks: [] as Array<Record<string, unknown>>,
  recent: null as { checkedAt: Date; found: number } | null,
}));

vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/db")>()),
  addContactToAccount: vi.fn(async (_prisma: unknown, input: Record<string, unknown>) => {
    saved.contacts.push(input);
    return { id: "contact-1", name: input.name };
  }),
  addContactHandle: vi.fn(
    async (_prisma: unknown, _space: string, input: Record<string, unknown>) => {
      saved.handles.push(input);
    },
  ),
  recentSignalCheck: vi.fn(async () => saved.recent),
  recordSignalCheck: vi.fn(async (_prisma: unknown, input: Record<string, unknown>) => {
    saved.checks.push(input);
  }),
}));

const { companyPhones, companyPhonesOf, COMPANY_PHONE_LOOKUPS_PER_RUN } = await import(
  "./company-phones-tool.js"
);

const CNPJ = "11222333000181";

const PHONES = [
  { number: "1133334444", type: "FIXO", whatsapp: false, quality_grade: "B" },
  { number: "11999998888", type: "MOVEL", whatsapp: true, quality_grade: "A" },
  {
    number: "11988887777",
    type: "MOVEL",
    whatsapp: false,
    quality_grade: "C",
    owner_type: "CONTADOR",
  },
];

function credits() {
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async (_input: { credits: number }) => ({ ok: true as const, entryId: "e1" })),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
    recordProviderCost: vi.fn(async () => {}),
  };
}

function prisma(
  account: Record<string, unknown> | null = { id: "acc-1", name: "Acme", legalIdentifier: CNPJ },
) {
  return {
    targetAccount: { findFirst: vi.fn(async () => account) },
    signalCheck: {},
  } as never;
}

function service(body: unknown, status = 200) {
  const calls: string[] = [];
  const fetcher = vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(body), { status });
  });
  return { fetcher, calls };
}

function run(
  overrides: {
    credits?: ReturnType<typeof credits>;
    prisma?: never;
    args?: Record<string, unknown>;
    fetcher?: unknown;
    token?: string | undefined;
  } = {},
) {
  const ledger = overrides.credits ?? credits();
  return {
    ledger,
    result: companyPhones({
      prisma: overrides.prisma ?? prisma(),
      token: async () => ("token" in overrides ? overrides.token : "kf-key"),
      credits: ledger,
      context: { spaceId: "ws_1", userId: "u1" },
      botId: "bot-1",
      runId: "run-1",
      effectKey: "k1",
      args: { accountId: "acc-1", ...overrides.args },
      fetcher: overrides.fetcher as never,
    }) as Promise<Record<string, unknown>>,
  };
}

beforeEach(() => {
  saved.contacts.length = 0;
  saved.handles.length = 0;
  saved.checks.length = 0;
  saved.recent = null;
});

describe("the phones of an answer", () => {
  it("are the company's own, the ones with WhatsApp and the best grade first, never the accountant's", () => {
    expect(companyPhonesOf({ phones: PHONES })).toEqual([
      { number: "11999998888", kind: "mobile", whatsapp: true, quality: "A" },
      { number: "1133334444", kind: "landline", whatsapp: false, quality: "B" },
    ]);
    expect(companyPhonesOf({})).toEqual([]);
    expect(companyPhonesOf(null)).toEqual([]);
  });
});

describe("company_phones", () => {
  it("asks nothing and charges nothing when the month's ceiling has no room, telling the limit", async () => {
    const { fetcher } = service({ data: { phones: [PHONES[1]] }, cost: 0.74 });
    const ledger = { ...credits(), holdProviderCost: vi.fn(async () => null) };
    const { result } = run({ fetcher, credits: ledger as never });
    const answer = (await result) as { error: string; stop?: boolean };
    expect(answer.error).toMatch(/monthly limit/);
    expect(answer.error).not.toMatch(/kipflow/i);
    expect(answer.stop).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(ledger.spend).not.toHaveBeenCalled();
  });

  it("writes the real cost on the hold, and not a second time on the tally", async () => {
    const { fetcher } = service({ data: { phones: [PHONES[1]] }, cost: 0.74 });
    const settle = vi.fn(async () => {});
    const ledger = { ...credits(), holdProviderCost: vi.fn(async () => ({ settle })) };
    await run({ fetcher, credits: ledger as never }).result;
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(expect.any(Number));
    expect(ledger.recordProviderCost).not.toHaveBeenCalled();
  });

  it("looks up one phone by the CNPJ, charges what it found and records it on the company contact", async () => {
    const { fetcher, calls } = service({ data: { phones: [PHONES[1]] }, cost: 0.74 });
    const { result, ledger } = run({ fetcher });
    const answer = (await result) as { phones: unknown[]; creditsSpent: number };
    expect(calls[0]).toContain(`/v2/contacts/companies/${CNPJ}/phones`);
    expect(calls[0]).toContain("size=1");
    expect(answer.phones).toHaveLength(1);
    expect(answer.creditsSpent).toBe(COMPANY_PHONE_CREDITS);
    expect(ledger.spend).toHaveBeenCalledTimes(1);
    expect(ledger.spend.mock.calls[0]?.[0].credits).toBe(COMPANY_PHONE_CREDITS);
    expect(ledger.refund).not.toHaveBeenCalled();
    expect(ledger.recordProviderCost).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "kipflow" }),
    );
    expect(saved.contacts[0]).toMatchObject({
      name: "Atendimento — Acme",
      role: "Contato comercial",
      phone: "11999998888",
    });
    expect(saved.handles).toEqual([
      expect.objectContaining({ kind: "phone", value: "11999998888", label: "Celular (WhatsApp)" }),
    ]);
    expect(saved.checks).toEqual([
      expect.objectContaining({ cnpj: CNPJ, sourceId: "phones:any", found: 1 }),
    ]);
  });

  it("asks only for the kind the person wanted", async () => {
    const { fetcher, calls } = service({ data: { phones: [PHONES[0]] }, cost: 0.74 });
    await run({ fetcher, args: { type: "landline" } }).result;
    expect(calls[0]).toContain("type=FIXO");
  });

  it("charges only the phones found: the hold is given back and what was found is charged on its own", async () => {
    const { fetcher } = service({ data: { phones: [PHONES[1]] }, cost: 0.74 });
    const { result, ledger } = run({ fetcher, args: { count: 3 } });
    const answer = (await result) as { creditsSpent: number };
    expect(ledger.spend.mock.calls.map((call) => call[0].credits)).toEqual([
      3 * COMPANY_PHONE_CREDITS,
      COMPANY_PHONE_CREDITS,
    ]);
    expect(ledger.refund).toHaveBeenCalledTimes(1);
    expect(answer.creditsSpent).toBe(COMPANY_PHONE_CREDITS);
  });

  it("gives everything back and records nothing when no phone is found", async () => {
    const { fetcher } = service({ data: { phones: [] }, cost: 0 });
    const { result, ledger } = run({ fetcher });
    const answer = (await result) as { phones: unknown[]; creditsSpent: number };
    expect(answer.phones).toEqual([]);
    expect(answer.creditsSpent).toBe(0);
    expect(ledger.refund).toHaveBeenCalledTimes(1);
    expect(saved.contacts).toEqual([]);
    expect(saved.checks).toEqual([expect.objectContaining({ found: 0 })]);
  });

  it("gives the hold back when the service fails", async () => {
    const { fetcher } = service({}, 500);
    const { result, ledger } = run({ fetcher });
    expect((await result).error).toBeTruthy();
    expect(ledger.refund).toHaveBeenCalledTimes(1);
    expect(saved.contacts).toEqual([]);
  });

  it("does not look up again within the cooldown, nor spend", async () => {
    saved.recent = { checkedAt: new Date("2026-11-01T00:00:00Z"), found: 1 };
    const { fetcher } = service({ data: { phones: [PHONES[1]] } });
    const { result, ledger } = run({ fetcher });
    expect((await result).alreadyLookedUp).toBe("2026-11-01");
    expect(fetcher).not.toHaveBeenCalled();
    expect(ledger.spend).not.toHaveBeenCalled();
  });

  it("needs the CNPJ and never guesses one", async () => {
    const { fetcher } = service({});
    const { result, ledger } = run({
      fetcher,
      prisma: prisma({ id: "acc-1", name: "Acme", legalIdentifier: null }),
    });
    expect((await result).reason).toBe("no_cnpj");
    expect(fetcher).not.toHaveBeenCalled();
    expect(ledger.spend).not.toHaveBeenCalled();
  });

  it("refuses a count outside 1 to 3, an unknown account and a missing key, spending nothing", async () => {
    const { fetcher } = service({});
    const tooMany = run({ fetcher, args: { count: 4 } });
    expect((await tooMany.result).error).toMatch(/whole number/);
    const unknown = run({ fetcher, prisma: prisma(null) });
    expect((await unknown.result).error).toBe("Account not found.");
    const noKey = run({ fetcher, token: undefined });
    expect((await noKey.result).error).toBeTruthy();
    for (const attempt of [tooMany, unknown, noKey])
      expect(attempt.ledger.spend).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops a run that has already made its lookups", async () => {
    const { fetcher } = service({ data: { phones: [PHONES[1]] }, cost: 0.74 });
    const externalEffect = { count: vi.fn(async () => COMPANY_PHONE_LOOKUPS_PER_RUN + 1) };
    const { result, ledger } = run({
      fetcher,
      prisma: { ...(prisma() as object), externalEffect } as never,
    });
    expect((await result).stop).toBe(true);
    expect(ledger.spend).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("charges nothing when the workspace has no credits left", async () => {
    const { fetcher } = service({ data: { phones: [PHONES[1]] } });
    const ledger = credits();
    ledger.spend.mockResolvedValueOnce({ ok: false, balance: {} } as never);
    const { result } = run({ fetcher, credits: ledger });
    expect((await result).error).toMatch(/credits/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
