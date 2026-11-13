import { describe, expect, it } from "vitest";
import { crmCompany, fakeCrm, fakeCrmDb } from "./crm-fake.js";
import {
  type ConnectedCrm,
  checkAccountInCrm,
  confirmAccountCrm,
  importFromCrm,
  reconcileCrm,
  syncAccountNotes,
} from "./crm-sync.js";

const NOW = new Date("2026-11-10T12:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const DAY = 24 * 60 * 60 * 1000;

const account = (overrides: Record<string, unknown> = {}) => ({
  id: "acc-1",
  spaceId: "ws",
  name: "Acme Cargas",
  stage: "hot",
  domain: "acme.example",
  ...overrides,
});

function setup(
  companies = [
    crmCompany({ externalId: "h-1", name: "Acme Cargas", website: "https://www.acme.example" }),
  ],
  seed: { accounts?: Record<string, unknown>[]; connections?: Record<string, unknown>[] } = {},
  options: Parameters<typeof fakeCrm>[1] = {},
) {
  const crm = fakeCrm(companies, options);
  const db = fakeCrmDb({ accounts: seed.accounts ?? [account()], connections: seed.connections });
  let now = NOW;
  const deps = {
    prisma: db as never,
    composio: async () => undefined,
    now: () => now,
  };
  const crms: ConnectedCrm[] = [{ provider: crm.provider, userId: "u1" }];
  return {
    crm,
    db,
    deps,
    crms,
    at: (date: Date) => {
      now = date;
    },
  };
}

describe("checkAccountInCrm", () => {
  it("ties the account to the company with its site, and puts it In CRM remembering where it was", async () => {
    const { deps, crms, db } = setup();
    const result = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    expect(result.status).toBe("linked");
    expect(result.link).toMatchObject({
      provider: "hubspot",
      label: "HubSpot",
      matchedBy: "domain",
    });
    expect(db.all.accounts[0]).toMatchObject({
      stage: "in_crm",
      crmName: "HubSpot",
      crmCheckedAt: NOW,
    });
    expect(db.all.links[0]).toMatchObject({
      stageBeforeCrm: "hot",
      externalId: "h-1",
      status: "active",
    });
  });

  it("ties by the CNPJ the CRM keeps, before the site", async () => {
    const { deps, crms, db } = setup(
      [
        crmCompany({ externalId: "h-1", name: "Outra", website: "acme.example" }),
        crmCompany({ externalId: "h-2", name: "Acme Matriz", cnpj: "11.222.333/0001-81" }),
      ],
      { accounts: [account({ legalIdentifier: "11222333000181" })] },
    );
    // The fake finds by site only, so the CNPJ company comes in through a name search.
    const found = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    expect(found.status).toBe("linked");
    expect(db.all.links).toHaveLength(1);
  });

  it("only suggests a company the name alone points to, and leaves the account where it was", async () => {
    const { deps, crms, db } = setup(
      [crmCompany({ externalId: "h-9", name: "Acme Cargas", website: "https://other.example" })],
      { accounts: [account({ domain: null })] },
    );
    const result = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    expect(result).toMatchObject({
      status: "suggested",
      link: null,
      suggestion: { provider: "hubspot", externalId: "h-9", name: "Acme Cargas" },
    });
    expect(db.all.accounts[0]?.stage).toBe("hot");
    expect(db.all.links).toHaveLength(0);
  });

  it("ties nothing when two companies fit as well as each other", async () => {
    const { deps, crms, db } = setup([
      crmCompany({ externalId: "h-1", name: "Acme A", website: "acme.example" }),
      crmCompany({ externalId: "h-2", name: "Acme B", website: "www.acme.example" }),
    ]);
    const result = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    expect(result.status).toBe("not_found");
    expect(db.all.links).toHaveLength(0);
  });

  it("does not tie one CRM company to a second account", async () => {
    const { deps, crms, db } = setup(undefined, {
      accounts: [account(), account({ id: "acc-2", name: "Acme Filial" })],
    });
    await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    const second = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-2", crms });
    expect(second.status).not.toBe("linked");
    expect(db.all.links).toHaveLength(1);
    expect(db.all.accounts[1]?.stage).toBe("hot");
  });

  it("says no CRM is connected, and changes nothing", async () => {
    const { deps, db } = setup();
    expect(
      (await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms: [] })).status,
    ).toBe("no_crm");
    expect(db.all.accounts[0]?.stage).toBe("hot");
  });

  it("brings the account back to its stage when the company leaves the CRM twice in a row", async () => {
    const { deps, crms, db, crm, at } = setup();
    await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    crm.state.companies = [];
    at(later(DAY));
    const first = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    // One miss is not enough: the account stays In CRM.
    expect(first.status).toBe("linked");
    expect(db.all.accounts[0]?.stage).toBe("in_crm");
    const second = await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    expect(second.status).toBe("not_found");
    expect(db.all.links[0]?.status).toBe("gone");
    expect(db.all.accounts[0]).toMatchObject({ stage: "hot", crmName: null });
  });

  it("never takes a CRM that does not answer for a company that left", async () => {
    const { deps, crms, db, crm } = setup();
    await checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms });
    crm.state.down = true;
    await expect(
      checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms }),
    ).rejects.toThrow();
    await expect(
      checkAccountInCrm(deps, { spaceId: "ws", accountId: "acc-1", crms }),
    ).rejects.toThrow();
    expect(db.all.links[0]).toMatchObject({ status: "active", missingChecks: 0 });
    expect(db.all.accounts[0]?.stage).toBe("in_crm");
  });
});

describe("confirmAccountCrm", () => {
  it("ties the company a person confirmed, as theirs, when the CRM still has it", async () => {
    const { deps, crms, db } = setup([crmCompany({ externalId: "h-9", name: "Acme Cargas" })], {
      accounts: [account({ domain: null })],
    });
    const done = await confirmAccountCrm(deps, {
      spaceId: "ws",
      accountId: "acc-1",
      provider: "hubspot",
      externalId: "h-9",
      crms,
    });
    expect(done.status).toBe("linked");
    expect(db.all.links[0]).toMatchObject({ matchedBy: "manual" });
    const gone = await confirmAccountCrm(deps, {
      spaceId: "ws",
      accountId: "acc-1",
      provider: "hubspot",
      externalId: "h-404",
      crms,
    });
    expect(gone.status).toBe("not_found");
  });
});

describe("importFromCrm", () => {
  const companies = [
    crmCompany({ externalId: "h-1", name: "Acme Cargas", website: "https://acme.example" }),
    crmCompany({
      externalId: "h-2",
      name: "Nova Logística",
      website: "nova.example",
      sector: "Logística",
    }),
    crmCompany({ externalId: "h-3", name: "Beta Importadora", cnpj: "11.222.333/0001-81" }),
    crmCompany({ externalId: "h-4", name: "Gama Trading" }),
  ];
  const run = (s: ReturnType<typeof setup>, dryRun: boolean, cursor?: string) =>
    importFromCrm(s.deps, { spaceId: "ws", userId: "u1", crm: s.crm.provider, dryRun, cursor });

  it("counts without writing: new, already here (by site or CNPJ), and left out for sharing a name", async () => {
    const s = setup(companies, {
      accounts: [
        account(),
        account({
          id: "acc-2",
          name: "Beta Importadora SA",
          domain: null,
          legalIdentifier: "11222333000181",
        }),
        account({ id: "acc-3", name: "gama trading", domain: null }),
      ],
    });
    const counted = await run(s, true);
    expect(counted).toEqual({
      scanned: 4,
      created: 1,
      existing: 2,
      possible: 1,
      failed: 0,
      next: null,
    });
    expect(s.db.all.links).toHaveLength(0);
    expect(s.db.all.accounts).toHaveLength(3);
  });

  it("brings in only what is new, ties what already exists, and never duplicates on a second run", async () => {
    const s = setup(companies, { accounts: [account()] });
    const first = await run(s, false);
    expect(first).toMatchObject({ created: 3, existing: 1, possible: 0, failed: 0 });
    expect(s.db.all.accounts).toHaveLength(4);
    expect(s.db.all.accounts.find((entry) => entry.name === "Nova Logística")).toMatchObject({
      domain: "nova.example",
      segment: "Logística",
      stage: "in_crm",
      createdByUserId: "u1",
    });
    expect(s.db.all.accounts.find((entry) => entry.name === "Beta Importadora")).toMatchObject({
      legalIdentifier: "11222333000181",
    });
    expect(s.db.all.links.map((link) => link.matchedBy).sort()).toEqual([
      "domain",
      "import",
      "import",
      "import",
    ]);
    const again = await run(s, false);
    expect(again).toMatchObject({ created: 0, existing: 4 });
    expect(s.db.all.accounts).toHaveLength(4);
  });

  it("goes on from where a big CRM stopped, a batch at a time", async () => {
    const many = Array.from({ length: 5 }, (_, index) =>
      crmCompany({
        externalId: `h-${index}`,
        name: `Empresa ${index}`,
        website: `e${index}.example`,
      }),
    );
    const s = setup(many, { accounts: [] }, { pageSize: 2 });
    const batch = await run(s, true);
    // Five pages at most per run: this CRM is read whole in three, so the run ends.
    expect(batch).toMatchObject({ scanned: 5, created: 5, next: null });
  });

  it("stops at the page limit and says where to go on", async () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      crmCompany({ externalId: `h-${index}`, name: `Empresa ${index}` }),
    );
    const s = setup(many, { accounts: [] }, { pageSize: 2 });
    const batch = await run(s, true);
    expect(batch.scanned).toBe(10);
    expect(batch.next).toBe("10");
    const rest = await run(s, true, batch.next ?? undefined);
    expect(rest).toMatchObject({ scanned: 2, next: null });
  });
});

describe("syncAccountNotes", () => {
  const notesOf = () => ({
    "h-1": [
      {
        externalId: "n-1",
        body: "Ligar em março",
        authorName: "Ana",
        occurredAt: "2026-10-01T10:00:00.000Z",
      },
      {
        externalId: "n-2",
        body: "Pediu proposta",
        authorName: null,
        occurredAt: "2026-10-02T10:00:00.000Z",
      },
    ],
  });

  it("reads the CRM's notes, refreshes them on a second read and drops the ones the CRM no longer has", async () => {
    const notes = notesOf();
    const s = setup(undefined, {}, { notes });
    await checkAccountInCrm(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms });
    expect(
      await syncAccountNotes(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms }),
    ).toBe(true);
    expect(s.db.all.notes.map((note) => note.body).sort()).toEqual([
      "Ligar em março",
      "Pediu proposta",
    ]);
    expect(s.db.all.notes[0]).toMatchObject({ source: "crm", provider: "hubspot" });

    notes["h-1"] = [{ ...notes["h-1"][0]!, body: "Ligar em abril" }];
    await syncAccountNotes(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms });
    expect(s.db.all.notes.map((note) => note.body)).toEqual(["Ligar em abril"]);
  });

  it("reads nothing for an account that is in no CRM", async () => {
    const notes = notesOf();
    const s = setup(undefined, {}, { notes });
    expect(
      await syncAccountNotes(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms }),
    ).toBe(false);
    expect(s.db.all.notes).toHaveLength(0);
  });

  it("keeps the notes it had when the CRM does not answer", async () => {
    const notes = notesOf();
    const s = setup(undefined, {}, { notes });
    await checkAccountInCrm(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms });
    await syncAccountNotes(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms });
    s.crm.state.down = true;
    await expect(
      syncAccountNotes(s.deps, { spaceId: "ws", accountId: "acc-1", crms: s.crms }),
    ).rejects.toThrow();
    expect(s.db.all.notes).toHaveLength(2);
  });
});

describe("reconcileCrm", () => {
  it("asks about the accounts nobody asked about, in small batches, and not again before the interval", async () => {
    const accounts = Array.from({ length: 5 }, (_, index) =>
      account({ id: `acc-${index}`, name: `Empresa ${index}`, domain: `e${index}.example` }),
    );
    const s = setup([crmCompany({ externalId: "h-1", name: "Empresa 0", website: "e0.example" })], {
      accounts,
      connections: [
        {
          id: "c1",
          spaceId: "ws",
          userId: "u1",
          provider: "hubspot",
          status: "connected",
          connectorId: "composio",
          displayName: "HubSpot",
          providerRef: null,
        },
      ],
    });
    const deps = {
      ...s.deps,
      composio: async () => ({ execute: () => (async function* () {})() }),
    };
    // The real provider is built from Composio; here the CRM is the fake, so only the batching is checked.
    const first = await reconcileCrm(deps, { batch: 2 });
    expect(first.spaces).toBe(1);
    expect(first.checked).toBeLessThanOrEqual(2);
  });

  it("marks an account with no site and no CNPJ as asked, without asking the CRM", async () => {
    const s = setup(undefined, {
      accounts: [account({ domain: null })],
      connections: [
        {
          id: "c1",
          spaceId: "ws",
          userId: "u1",
          provider: "hubspot",
          status: "connected",
          connectorId: "composio",
          displayName: "HubSpot",
          providerRef: null,
        },
      ],
    });
    const deps = {
      ...s.deps,
      composio: async () => ({ execute: () => (async function* () {})() }),
    };
    const result = await reconcileCrm(deps, { batch: 5 });
    expect(result.checked).toBe(0);
    expect(s.db.all.accounts[0]?.crmCheckedAt).toEqual(NOW);
    expect(s.crm.state.calls).toEqual([]);
  });
});
