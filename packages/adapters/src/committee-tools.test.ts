import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { findCommittee } from "./committee-tools.js";
import { type EnrichedMember, EnrichmentCallError, type EnrichmentProvider } from "./enrichment.js";

const PRICE = PLATFORM_ACTION_CREDITS["enrich.committee_member"];

function credits(options: { ok?: (call: number) => boolean } = {}) {
  let calls = 0;
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async () => {
      calls += 1;
      return options.ok?.(calls) === false
        ? { ok: false as const, balance: {} as never }
        : { ok: true as const, entryId: `e${calls}` };
    }),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

function prisma(options: { account?: object | null; known?: object[] } = {}) {
  return {
    targetAccount: {
      findFirst: vi.fn(async () =>
        options.account === undefined
          ? { id: "acc-1", name: "Acme Cargas", domain: "acme.com.br" }
          : options.account,
      ),
    },
    targetContact: { findMany: vi.fn(async () => options.known ?? []) },
  } as never;
}

function provider(over: Partial<EnrichmentProvider> = {}): EnrichmentProvider {
  return {
    person: vi.fn(),
    company: vi.fn(),
    workEmail: vi.fn(async () => null),
    phone: vi.fn(async () => null),
    people: vi.fn(async () => []),
    ...over,
  } as EnrichmentProvider;
}

const base = {
  context: { spaceId: "ws_1", userId: "u1" },
  botId: "bot-1",
  runId: "run-1",
  effectKey: "fx-1",
};

const rita: EnrichedMember = {
  fullName: "Rita Souza",
  title: "Diretora de Compras",
  linkedinUrl: "https://linkedin.com/in/rita",
  email: "rita@acme.com.br",
  phone: "+5511999990000",
};
const caio: EnrichedMember = {
  fullName: "Caio Lima",
  title: "Gerente de Suprimentos",
  linkedinUrl: "https://linkedin.com/in/caio",
};

const run = (args: Record<string, unknown>, deps: Partial<Parameters<typeof findCommittee>[0]>) =>
  findCommittee({
    ...base,
    prisma: prisma(),
    provider: provider(),
    credits: credits(),
    args: { accountId: "acc-1", ...args },
    ...deps,
  });

describe("committee_find", () => {
  it("charges each person on their own key, completes what is missing and gives them back without recording anything", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async (_lookup, onCost) => {
        onCost?.(2_000);
        return [rita, caio];
      }),
      workEmail: vi.fn(async (_lookup, onCost) => {
        onCost?.(400);
        return { email: "caio@acme.com.br" };
      }),
      phone: vi.fn(async (_lookup, onCost) => {
        onCost?.(600);
        return "+5511988880000";
      }),
    });
    const result = await run(
      { people: 2, roles: ["Compras", "Suprimentos"] },
      { credits: meter, provider: lookup },
    );
    expect(lookup.people).toHaveBeenCalledWith(
      {
        domain: "acme.com.br",
        company: "Acme Cargas",
        roles: ["Compras", "Suprimentos"],
        limit: 2,
      },
      expect.any(Function),
    );
    expect(meter.spend).toHaveBeenCalledTimes(2);
    expect(meter.spend).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        credits: PRICE,
        action: "enrich.committee_member",
        source: "spend:fx-1:0",
      }),
    );
    expect(meter.spend).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ source: "spend:fx-1:1" }),
    );
    // Rita came complete: nothing more was asked. Caio's e-mail and phone were looked up.
    expect(lookup.workEmail).toHaveBeenCalledOnce();
    expect(lookup.phone).toHaveBeenCalledOnce();
    // The search is paid for on the first person's charge.
    expect(meter.recordCost).toHaveBeenNthCalledWith(1, "e1", 2_000n);
    expect(meter.recordCost).toHaveBeenNthCalledWith(2, "e2", 1_000n);
    expect(meter.refund).not.toHaveBeenCalled();
    expect(result).toEqual({
      people: [
        {
          name: "Rita Souza",
          title: "Diretora de Compras",
          linkedinUrl: "https://linkedin.com/in/rita",
          email: "rita@acme.com.br",
          phone: "+5511999990000",
        },
        {
          name: "Caio Lima",
          title: "Gerente de Suprimentos",
          linkedinUrl: "https://linkedin.com/in/caio",
          email: "caio@acme.com.br",
          phone: "+5511988880000",
        },
      ],
      notFound: 0,
      creditsSpent: PRICE * 2,
    });
  });

  it("gives the credits back for a person with neither an e-mail nor a phone, and says how many were not found", async () => {
    const meter = credits();
    const result = await run(
      { people: 3 },
      { credits: meter, provider: provider({ people: vi.fn(async () => [rita, caio]) }) },
    );
    expect(meter.refund).toHaveBeenCalledWith("e2");
    expect(result).toMatchObject({
      people: [{ name: "Rita Souza" }],
      notFound: 2,
      creditsSpent: PRICE,
    });
  });

  it("charges nothing when nobody is found", async () => {
    const meter = credits();
    const result = await run({ people: 2 }, { credits: meter });
    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toEqual({ people: [], notFound: 2, creditsSpent: 0 });
  });

  it("stops at the person it cannot pay for, and keeps the ones already found", async () => {
    const meter = credits({ ok: (call) => call < 2 });
    const result = await run(
      { people: 2 },
      {
        credits: meter,
        provider: provider({
          people: vi.fn(async () => [rita, { ...rita, fullName: "Ana", email: "ana@acme.com.br" }]),
        }),
      },
    );
    expect(result).toMatchObject({
      people: [{ name: "Rita Souza" }],
      notFound: 1,
      creditsSpent: PRICE,
      noCredits: true,
    });
  });

  it("asks for the people already in the committee on top, and leaves them out", async () => {
    const lookup = provider({
      people: vi.fn(async () => [rita, { ...caio, email: "caio@acme.com.br" }]),
    });
    const result = await run(
      { people: 1 },
      {
        provider: lookup,
        prisma: prisma({
          known: [
            { name: "Rita Souza", email: null, linkedinUrl: "https://linkedin.com/in/rita/" },
          ],
        }),
      },
    );
    expect(lookup.people).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 2 }),
      expect.any(Function),
    );
    expect(result).toMatchObject({ people: [{ name: "Caio Lima" }], notFound: 0 });
    expect((result as { people: unknown[] }).people).toHaveLength(1);
  });

  it("refuses an account of another workspace, and a number of people it does not do", async () => {
    expect(await run({}, { prisma: prisma({ account: null }) })).toEqual({
      error: "Account not found.",
    });
    expect(await run({ people: 0 }, {})).toEqual({ error: "people is a number from 1 to 10." });
    expect(await run({ people: 11 }, {})).toEqual({ error: "people is a number from 1 to 10." });
  });

  it("looks for three people when it is not told how many", async () => {
    const lookup = provider();
    await run({}, { provider: lookup });
    expect(lookup.people).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 3 }),
      expect.any(Function),
    );
  });

  it("answers with an error and no charge when the lookup service is down", async () => {
    const meter = credits();
    const result = await run(
      { people: 2 },
      {
        credits: meter,
        provider: provider({
          people: vi.fn(async () => {
            throw new Error("secret vendor detail");
          }),
        }),
      },
    );
    expect(result).toMatchObject({
      error: "Lookup is unavailable right now. Try again later.",
      stop: true,
    });
    expect((result as { guidance?: string }).guidance).toMatch(/unavailable/i);
    expect((result as { guidance?: string }).guidance).toMatch(/do not try connected apps/i);
    expect(JSON.stringify(result)).not.toMatch(/vendor|treg|apify|composio/i);
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("distinguishes a missing key from an HTTP failure, without charging", async () => {
    const meter = credits();
    const missing = await run(
      { people: 1 },
      {
        credits: meter,
        provider: provider({
          people: vi.fn(async () => {
            throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
          }),
        }),
      },
    );
    expect(missing).toMatchObject({
      error: "Lookup is not set up.",
      stop: true,
    });
    expect((missing as { guidance?: string }).guidance).toMatch(/not set up/i);

    const http = await run(
      { people: 1 },
      {
        credits: meter,
        provider: provider({
          people: vi.fn(async () => {
            throw new EnrichmentCallError(
              "unavailable",
              "The enrichment service answered 401.",
              401,
            );
          }),
        }),
      },
    );
    expect(http).toMatchObject({
      error: "Lookup is unavailable right now. Try again later.",
      stop: true,
    });
    expect(meter.spend).not.toHaveBeenCalled();
  });
});
