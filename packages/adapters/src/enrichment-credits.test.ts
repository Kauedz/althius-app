import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { enrichWithCredits } from "./enrichment-credits.js";

const base = {
  context: { spaceId: "ws", userId: "u1" },
  botId: "bot-1",
  runId: "run-1",
  effectKey: "effect-1",
};

function setup(options: { balance?: boolean; found?: boolean; fails?: boolean } = {}) {
  const provider = {
    person: vi.fn(async (_lookup?: unknown, _onCost?: (micros: number) => void) => {
      if (options.fails) throw new Error("down");
      return options.found === false ? null : { fullName: "Ada" };
    }),
    company: vi.fn(async () => ({ name: "Acme" })),
    workEmail: vi.fn(async () => ({ email: "a@b.test" })),
    people: vi.fn(async () => []),
    phone: vi.fn(async () => null),
  };
  const credits = {
    organizationOf: vi.fn(async () => "org-1"),
    spend: vi.fn(async () =>
      options.balance === false
        ? { ok: false as const, balance: { monthlyRemaining: 0, topup: 0, total: 0 } }
        : { ok: true as const, entryId: "entry-1" },
    ),
    refund: vi.fn(async () => undefined),
    recordCost: vi.fn(async () => undefined),
  };
  return { provider, credits };
}

const person = { kind: "person", email: "a@b.test" };

describe("enrichWithCredits", () => {
  it("charges the price of the lookup before looking, and keeps the charge when something is found", async () => {
    const { provider, credits } = setup();
    const result = await enrichWithCredits({ ...base, provider, credits, args: person });
    expect(result).toEqual({ found: true, data: { fullName: "Ada" } });
    expect(credits.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-1",
        credits: PLATFORM_ACTION_CREDITS["enrich.person"],
        action: "enrich.person",
        spaceId: "ws",
        userId: "u1",
        botId: "bot-1",
        runId: "run-1",
        source: "spend:effect-1",
      }),
    );
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it("prices each kind of lookup on its own", async () => {
    for (const [args, price] of [
      [{ kind: "company", domain: "acme.test" }, PLATFORM_ACTION_CREDITS["enrich.company"]],
      [
        { kind: "email", linkedinUrl: "https://linkedin.com/in/a" },
        PLATFORM_ACTION_CREDITS["enrich.email"],
      ],
    ] as const) {
      const { provider, credits } = setup();
      await enrichWithCredits({ ...base, provider, credits, args });
      expect(credits.spend).toHaveBeenCalledWith(expect.objectContaining({ credits: price }));
    }
  });

  it("gives the credits back when nothing is found", async () => {
    const { provider, credits } = setup({ found: false });
    expect(await enrichWithCredits({ ...base, provider, credits, args: person })).toEqual({
      found: false,
    });
    expect(credits.refund).toHaveBeenCalledWith("entry-1");
  });

  it("gives the credits back when the lookup fails", async () => {
    const { provider, credits } = setup({ fails: true });
    const result = await enrichWithCredits({ ...base, provider, credits, args: person });
    expect(result).toEqual({ error: "Lookup is unavailable right now. Try again later." });
    expect(credits.refund).toHaveBeenCalledWith("entry-1");
  });

  it("does not look anything up without credits, and says so", async () => {
    const { provider, credits } = setup({ balance: false });
    const result = await enrichWithCredits({ ...base, provider, credits, args: person });
    expect(result).toEqual({
      error:
        "Not enough credits left. The monthly credits renew on the 1st, or an admin can add a top-up.",
    });
    expect(provider.person).not.toHaveBeenCalled();
  });

  it("records what the lookup really cost on the charge, found or not", async () => {
    const { provider, credits } = setup();
    provider.person.mockImplementation(
      async (_lookup: unknown, onCost?: (micros: number) => void) => {
        onCost?.(4950);
        return { fullName: "Ada" };
      },
    );
    await enrichWithCredits({ ...base, provider, credits, args: person });
    expect(credits.recordCost).toHaveBeenCalledWith("entry-1", 4950n);

    const miss = setup({ found: false });
    miss.provider.person.mockImplementation(
      async (_lookup: unknown, onCost?: (micros: number) => void) => {
        onCost?.(120);
        return null;
      },
    );
    await enrichWithCredits({
      ...base,
      provider: miss.provider,
      credits: miss.credits,
      args: person,
    });
    expect(miss.credits.recordCost).toHaveBeenCalledWith("entry-1", 120n);
  });

  it("records no cost when the service reported none", async () => {
    const { provider, credits } = setup();
    await enrichWithCredits({ ...base, provider, credits, args: person });
    expect(credits.recordCost).not.toHaveBeenCalled();
  });

  it("charges nothing when the request is incomplete", async () => {
    const { provider, credits } = setup();
    const result = await enrichWithCredits({
      ...base,
      provider,
      credits,
      args: { kind: "person" },
    });
    expect(result).toEqual({
      error: "Give an email, a LinkedIn URL, or a name with a company domain.",
    });
    expect(credits.spend).not.toHaveBeenCalled();
  });
});
