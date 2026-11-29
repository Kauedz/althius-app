import { describe, expect, it, vi } from "vitest";
import { findCommittee } from "./committee-tools.js";
import type { ConnectedCommitteeSource } from "./committee-connected-providers.js";
import type { EnrichedMember } from "./enrichment.js";

/**
 * "The committee was found" has to mean "the people are in the account". These run the search over a small contact
 * table and read the table afterwards, not the answer. People come from the apps the workspace connected, and the
 * search never charges platform credits.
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
    Object.entries(where).every(([key, value]) =>
      value && typeof value === "object" && "in" in value
        ? (value as { in: unknown[] }).in.includes(row[key])
        : row[key] === value,
    );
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

type Lookups = {
  people?: ReturnType<typeof vi.fn>;
  workEmail?: ReturnType<typeof vi.fn>;
  phone?: ReturnType<typeof vi.fn>;
};

/** A connected app as the search sees it: it finds people, and the e-mail and phone of a named person. */
function connectedApp(over: Lookups = {}) {
  const source = {
    app: "apollo",
    people: over.people ?? vi.fn(async () => []),
    workEmail: over.workEmail ?? vi.fn(async () => null),
    phone: over.phone ?? vi.fn(async () => null),
  };
  return source as typeof source & ConnectedCommitteeSource;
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

function search(
  db: ReturnType<typeof database>,
  app: ConnectedCommitteeSource | undefined,
  args: Record<string, unknown> = {},
  meter = credits(),
) {
  return findCommittee({
    context: { spaceId: "ws_1", userId: "u1" },
    botId: "bot-1",
    runId: "run-1",
    effectKey: "fx-1",
    prisma: db.prisma,
    credits: meter,
    connected: app ? new Map([["apollo", app]]) : new Map(),
    args: { accountId: "acc-1", people: 2, ...args },
  } as never);
}

describe("the people the committee search finds are recorded in the account", () => {
  it("records each person with the e-mail, phone and profile that were found, as a suggestion", async () => {
    const db = database();
    const result = (await search(
      db,
      connectedApp({ people: vi.fn(async () => [rita, caio]) }),
    )) as {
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

  it("says the details came from a connected app, and charges nothing", async () => {
    const db = database();
    const meter = credits();
    const app = connectedApp({
      people: vi.fn(async () => [{ ...caio }]),
      workEmail: vi.fn(async () => "caio@acme.com.br"),
      phone: vi.fn(async () => "+5511988887777"),
    });
    const result = (await search(db, app, { people: 1 }, meter)) as { creditsSpent: number };
    expect(db.rows[0]).toMatchObject({
      email: "caio@acme.com.br",
      phone: "+5511988887777",
      provenance: {
        email: { source: "connected_app" },
        phone: { source: "connected_app" },
        linkedinUrl: { source: "connected_app" },
      },
    });
    expect(result.creditsSpent).toBe(0);
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("asks the person to connect a provider when none is connected, and records nobody", async () => {
    const db = database();
    const result = (await search(db, undefined)) as { error?: string; guidance?: string };
    expect(result.error).toBeTruthy();
    expect(result.guidance).toMatch(/connect a provider/i);
    expect(db.rows).toHaveLength(0);
  });

  it("does not record a person the account already has, nor a second row when the bot adds them", async () => {
    const db = database([
      { id: "c-0", spaceId: "ws_1", accountId: "acc-1", name: "Rita Souza", email: null },
    ]);
    await search(db, connectedApp({ people: vi.fn(async () => [rita, caio]) }));
    expect(db.rows.map((row) => row.name)).toEqual(["Rita Souza", "Caio Lima"]);
  });

  it("looks up and keeps only the details that were asked for", async () => {
    const app = connectedApp({
      people: vi.fn(async () => [{ ...caio }]),
      workEmail: vi.fn(async () => "caio@acme.com.br"),
      phone: vi.fn(async () => "+5511988887777"),
    });
    const onlyEmail = database();
    await search(onlyEmail, app, { people: 1, include: ["email"] });
    expect(app.phone).not.toHaveBeenCalled();
    expect(onlyEmail.rows[0]).toMatchObject({ email: "caio@acme.com.br", phone: null });

    const onlyPhone = database();
    app.workEmail.mockClear();
    await search(onlyPhone, app, { people: 1, include: ["phone"] });
    expect(app.workEmail).not.toHaveBeenCalled();
    expect(onlyPhone.rows[0]).toMatchObject({ email: null, phone: "+5511988887777" });

    // Neither: the profile alone, and nothing about e-mail or phone is looked up, even if the search returned them.
    const profileOnly = database();
    await search(profileOnly, connectedApp({ people: vi.fn(async () => [rita]) }), {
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
    const result = (await search(db, connectedApp({ people: vi.fn(async () => [caio]) }), {
      people: 1,
    })) as { people: Array<{ name: string; contactId?: string }> };
    expect(result.people).toEqual([expect.objectContaining({ name: "Caio Lima" })]);
    expect(result.people[0]?.contactId).toBeUndefined();
  });
});

describe("completing the people the account already has", () => {
  const partner = (over: Record<string, unknown> = {}) => ({
    id: "c-1",
    spaceId: "ws_1",
    accountId: "acc-1",
    name: "Maria Inventada Souza",
    role: "Sócio-Administrador",
    email: null,
    phone: null,
    linkedinUrl: null,
    committeeStatus: "suggested",
    ...over,
  });

  const appWith = (email: string | null, phone: string | null) =>
    connectedApp({
      workEmail: vi.fn(async () => email),
      phone: vi.fn(async () => phone),
      people: vi.fn(async () => []),
    });

  it("fills in the e-mail and the phone, charging nothing, and never searches for new people", async () => {
    const db = database([partner()]);
    const meter = credits();
    const app = appWith("maria@acme.com.br", "+5511977776666");
    const result = (await search(db, app, { contactIds: ["c-1"] }, meter)) as {
      people: Array<{ contactId: string }>;
      creditsSpent: number;
    };
    expect(app.people).not.toHaveBeenCalled();
    expect(result.creditsSpent).toBe(0);
    expect(meter.spend).not.toHaveBeenCalled();
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      name: "Maria Inventada Souza",
      role: "Sócio-Administrador",
      email: "maria@acme.com.br",
      phone: "+5511977776666",
      provenance: {
        email: { source: "connected_app" },
        phone: { source: "connected_app" },
      },
    });
    expect(result.people[0]?.contactId).toBe("c-1");
  });

  it("reports nothing found for a person nothing was found for", async () => {
    const db = database([partner()]);
    const result = (await search(db, appWith(null, null), { contactIds: ["c-1"] })) as {
      found: number;
      notFound: number;
      creditsSpent: number;
    };
    expect(result).toMatchObject({ found: 0, notFound: 1, creditsSpent: 0 });
    expect(db.rows[0]).toMatchObject({ email: null, phone: null });
  });

  it("looks up only what was asked for and only for who is missing it", async () => {
    const db = database([
      partner({ id: "c-1", name: "Maria Inventada Souza", email: "maria@acme.com.br" }),
      partner({ id: "c-2", name: "Carlos Inventado Lima" }),
    ]);
    const app = appWith("carlos@acme.com.br", "+5511955554444");
    await search(db, app, { contactIds: ["c-1", "c-2"], include: ["email"] });
    // The phone was switched off, and Maria already has her e-mail: only Carlos's e-mail is looked up.
    expect(app.phone).not.toHaveBeenCalled();
    expect(app.workEmail).toHaveBeenCalledTimes(1);
    expect(db.rows[0]).toMatchObject({ email: "maria@acme.com.br", phone: null });
    expect(db.rows[1]).toMatchObject({ email: "carlos@acme.com.br", phone: null });
  });

  it("keeps what the person already had, and does not touch people of another account", async () => {
    const db = database([
      partner({ phone: "+5511900000000" }),
      partner({ id: "c-9", accountId: "acc-2", name: "Outra Pessoa" }),
    ]);
    await search(db, appWith("maria@acme.com.br", "+5511977776666"), {
      contactIds: ["c-1", "c-9"],
    });
    expect(db.rows[0]).toMatchObject({ email: "maria@acme.com.br", phone: "+5511900000000" });
    expect(db.rows[1]).toMatchObject({ email: null });
  });
});
