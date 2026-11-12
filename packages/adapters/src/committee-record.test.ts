import { describe, expect, it, vi } from "vitest";
import { findCommittee } from "./committee-tools.js";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";

/**
 * "The committee was found" has to mean "the people are in the account". These run the search over a small contact
 * table and read the table afterwards, not the answer.
 */

function credits() {
  let calls = 0;
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async () => ({ ok: true as const, entryId: `e${++calls}` })),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

function database(known: Array<Record<string, unknown>> = []) {
  const rows: Array<Record<string, unknown>> = [...known];
  const withAccount = (row: Record<string, unknown>) => ({
    handles: [],
    account: { name: "Acme Cargas" },
    ...row,
  });
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  return {
    rows,
    prisma: {
      targetAccount: {
        findFirst: vi.fn(async () => ({ id: "acc-1", name: "Acme Cargas", domain: "acme.com.br" })),
      },
      targetContact: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const row = rows.find((candidate) => matches(candidate, where));
          return row ? withAccount(row) : null;
        }),
        findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) =>
          rows.filter((row) => matches(row, where ?? {})).map(withAccount),
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `c-${rows.length + 1}`, createdAt: new Date(), photo: null, ...data };
          rows.push(row);
          return withAccount(row);
        }),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
          const row = rows.find((candidate) => candidate.id === where.id);
          if (!row) throw new Error("not found");
          Object.assign(row, data);
          return withAccount(row);
        }),
      },
    } as never,
  };
}

function provider(over: Partial<EnrichmentProvider> = {}): EnrichmentProvider {
  return {
    person: vi.fn(),
    company: vi.fn(),
    workEmail: vi.fn(async () => null),
    phone: vi.fn(async () => null),
    people: vi.fn(async () => []),
    companyLinkedin: vi.fn(async () => null),
    linkedinEmployees: vi.fn(async () => []),
    ...over,
  } as EnrichmentProvider;
}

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

const run = (db: ReturnType<typeof database>, lookup: EnrichmentProvider, args = {}) =>
  findCommittee({
    context: { spaceId: "ws_1", userId: "u1" },
    botId: "bot-1",
    runId: "run-1",
    effectKey: "fx-1",
    prisma: db.prisma,
    provider: lookup,
    credits: credits(),
    args: { accountId: "acc-1", people: 2, ...args },
  });

describe("the people the committee search finds are recorded in the account", () => {
  it("records each person with the e-mail, phone and profile that were found, as a suggestion", async () => {
    const db = database();
    const result = (await run(db, provider({ people: vi.fn(async () => [rita, caio]) }))) as {
      people: Array<{ name: string; contactId?: string }>;
    };
    expect(db.rows).toHaveLength(2);
    expect(db.rows[0]).toMatchObject({
      name: "Rita Souza",
      role: "Diretora de Compras",
      email: "rita@acme.com.br",
      phone: "+5511999990000",
      linkedinUrl: "https://linkedin.com/in/rita",
      committeeStatus: "suggested",
      createdByBotId: "bot-1",
    });
    // The answer points at the recorded contact, so the bot completes it instead of adding a second one.
    expect(result.people.map((person) => person.contactId)).toEqual(["c-1", "c-2"]);
  });

  it("says where each detail came from and how sure it is", async () => {
    const db = database();
    const lookup = provider({
      people: vi.fn(async () => [{ ...caio }]),
      workEmail: vi.fn(async () => ({ email: "caio@acme.com.br", verified: true })),
      phone: vi.fn(async () => "+5511988887777"),
    });
    await run(db, lookup, { people: 1 });
    expect(db.rows[0]).toMatchObject({
      email: "caio@acme.com.br",
      phone: "+5511988887777",
      provenance: {
        email: { source: "platform_ai", confidence: "verified" },
        phone: { source: "platform_ai", confidence: "probable" },
        linkedinUrl: { source: "platform_ai", confidence: "probable" },
      },
    });
  });

  it("calls an e-mail the lookup did not confirm probable, not verified", async () => {
    const db = database();
    const lookup = provider({
      people: vi.fn(async () => [{ ...caio }]),
      workEmail: vi.fn(async () => ({ email: "caio@acme.com.br" })),
    });
    await run(db, lookup, { people: 1 });
    expect(db.rows[0]).toMatchObject({
      provenance: { email: { source: "platform_ai", confidence: "probable" } },
    });
  });

  it("leaves out an e-mail or phone that was found but not paid for", async () => {
    const db = database();
    const meter = credits();
    // Credits run out after the profile: the e-mail and the phone are not charged, so they are not kept.
    let spends = 0;
    meter.spend.mockImplementation(async () =>
      ++spends === 1
        ? { ok: true as const, entryId: "e1" }
        : ({ ok: false as const, balance: {} } as never),
    );
    await findCommittee({
      context: { spaceId: "ws_1", userId: "u1" },
      botId: "bot-1",
      runId: "run-1",
      effectKey: "fx-1",
      prisma: db.prisma,
      provider: provider({ people: vi.fn(async () => [rita]) }),
      credits: meter,
      args: { accountId: "acc-1", people: 1 },
    });
    expect(db.rows[0]).toMatchObject({ name: "Rita Souza", email: null, phone: null });
  });

  it("does not record a person the account already has, nor a second row when the bot adds them", async () => {
    const db = database([
      { id: "c-0", spaceId: "ws_1", accountId: "acc-1", name: "Rita Souza", email: null },
    ]);
    await run(db, provider({ people: vi.fn(async () => [rita, caio]) }));
    expect(db.rows.map((row) => row.name)).toEqual(["Rita Souza", "Caio Lima"]);
  });

  it("looks up, charges and keeps only the details that were asked for", async () => {
    const lookup = provider({
      people: vi.fn(async () => [{ ...caio }]),
      workEmail: vi.fn(async () => ({ email: "caio@acme.com.br", verified: true })),
      phone: vi.fn(async () => "+5511988887777"),
    });
    const onlyEmail = database();
    await run(onlyEmail, lookup, { people: 1, include: ["email"] });
    expect(lookup.phone).not.toHaveBeenCalled();
    expect(onlyEmail.rows[0]).toMatchObject({ email: "caio@acme.com.br", phone: null });

    const onlyPhone = database();
    (lookup.workEmail as ReturnType<typeof vi.fn>).mockClear();
    await run(onlyPhone, lookup, { people: 1, include: ["phone"] });
    expect(lookup.workEmail).not.toHaveBeenCalled();
    expect(onlyPhone.rows[0]).toMatchObject({ email: null, phone: "+5511988887777" });

    // Neither: the profile alone, and nothing about e-mail or phone is looked up, even if the search returned them.
    const profileOnly = database();
    await run(profileOnly, provider({ people: vi.fn(async () => [rita]) }), {
      people: 1,
      include: [],
    });
    expect(profileOnly.rows[0]).toMatchObject({ name: "Rita Souza", email: null, phone: null });
  });

  it("still answers with the people when recording fails", async () => {
    const db = database();
    (db.prisma as unknown as { targetContact: { create: unknown } }).targetContact.create = vi.fn(
      async () => {
        throw new Error("database down");
      },
    );
    const result = (await run(db, provider({ people: vi.fn(async () => [caio]) }), {
      people: 1,
    })) as { people: Array<{ name: string; contactId?: string }> };
    expect(result.people).toEqual([expect.objectContaining({ name: "Caio Lima" })]);
    expect(result.people[0]?.contactId).toBeUndefined();
  });
});
