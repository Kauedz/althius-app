import { describe, expect, it, vi } from "vitest";

import {
  accountCreate,
  accountGet,
  accountList,
  accountMarkInCrm,
  accountNextStep,
  accountsExport,
  accountsImport,
  accountUpdate,
  contactAdd,
  contactList,
  discoveryPropose,
  discoveryRoundCreate,
  discoveryRoundList,
  discoveryRoundRun,
  interactionAdd,
  interactionList,
  signalAdd,
  signalList,
} from "./account-tools.js";

const NOW = new Date("2026-10-31T12:00:00.000Z");
const creator = { createdByBotId: "bot-1", createdByUserId: "user-1" };

function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "acc-1",
    spaceId: "ws",
    name: "Acme",
    domain: "acme.example",
    segment: null,
    fit: null,
    stage: "discovery",
    createdByBotId: "bot-1",
    createdByUserId: "user-1",
    archivedAt: null,
    nextStepAt: null as Date | null,
    nextStepNote: null as string | null,
    createdAt: NOW,
    updatedAt: NOW,
    contacts: [],
    signals: [],
    interactions: [],
    ...overrides,
  };
}

function deps(prisma: Record<string, unknown>) {
  const onAccountChange = vi.fn(async () => {});
  return { deps: { prisma, onAccountChange } as never, onAccountChange };
}

describe("accountCreate", () => {
  it("creates an account in Discovery by default and tells the screens", async () => {
    const created = accountRow();
    const create = vi.fn(async () => created);
    const { deps: d, onAccountChange } = deps({
      targetAccount: {
        findFirst: vi
          .fn<() => Promise<unknown>>()
          .mockResolvedValueOnce(null)
          .mockResolvedValue(created),
        create,
      },
    });
    const result = await accountCreate(d, {
      spaceId: "ws",
      name: "Acme",
      domain: "ACME.example",
      ...creator,
    });
    expect(result).toMatchObject({ account: { name: "Acme", stage: "discovery" } });
    const data = (
      create.mock.calls[0] as unknown as [
        { data: { stage: string; domain: string; createdByBotId: string } },
      ]
    )[0].data;
    expect(data).toMatchObject({
      stage: "discovery",
      domain: "acme.example",
      createdByBotId: "bot-1",
    });
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });

  it("returns the existing account for a repeated domain instead of duplicating", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => accountRow({ id: "acc-9", name: "First" })),
        create,
      },
    });
    const result = await accountCreate(d, {
      spaceId: "ws",
      name: "Second",
      domain: "acme.example",
      ...creator,
    });
    expect(result).toMatchObject({ account: { id: "acc-9", name: "First" } });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses In CRM and reports it as text", async () => {
    const { deps: d, onAccountChange } = deps({ targetAccount: {} });
    const result = await accountCreate(d, {
      spaceId: "ws",
      name: "Acme",
      stage: "in_crm",
      ...creator,
    });
    expect(result).toEqual({ error: expect.stringContaining("in_crm") });
    expect(onAccountChange).not.toHaveBeenCalled();
  });

  it("reports invalid input as an error text, not a throw", async () => {
    const { deps: d } = deps({ targetAccount: {} });
    expect(await accountCreate(d, { spaceId: "ws", name: "  ", ...creator })).toEqual({
      error: expect.stringContaining("name"),
    });
    expect(
      await accountCreate(d, { spaceId: "ws", name: "Acme", domain: "acme", ...creator }),
    ).toEqual({
      error: expect.stringContaining("domain"),
    });
  });

  it("updates existing account when matching company name and enriches empty domain without duplicating", async () => {
    const existing = accountRow({ id: "acc-lavivi", name: "Lavivi Cosméticos Ltda", domain: null });
    let updated = false;
    const updateMany = vi.fn(async () => {
      updated = true;
      return { count: 1 };
    });
    const create = vi.fn();
    const findFirst = vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => {
      if (where?.OR) return null;
      return { ...existing, domain: updated ? "lavivi.com.br" : null };
    });
    const findMany = vi.fn(async () => [
      {
        id: "acc-lavivi",
        name: "Lavivi Cosméticos Ltda",
        domain: null,
        cnpj: null,
        size: null,
        city: null,
        state: null,
      },
    ]);
    const { deps: d, onAccountChange } = deps({
      targetAccount: {
        findFirst,
        findMany,
        updateMany,
        create,
      },
    });
    const result = await accountCreate(d, {
      spaceId: "ws",
      name: "Lavivi",
      domain: "lavivi.com.br",
      ...creator,
    });
    expect(result).toMatchObject({ account: { id: "acc-lavivi" } });
    expect(create).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-lavivi", spaceId: "ws" },
        data: expect.objectContaining({ domain: "lavivi.com.br" }),
      }),
    );
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });
});

describe("accountUpdate", () => {
  it("refuses an account id from another space", async () => {
    const { deps: d, onAccountChange } = deps({
      targetAccount: { updateMany: vi.fn(async () => ({ count: 0 })) },
    });
    expect(await accountUpdate(d, { spaceId: "ws", id: "other", stage: "fit" })).toEqual({
      error: "Account not found.",
    });
    expect(onAccountChange).not.toHaveBeenCalled();
  });

  it("refuses In CRM as a stage", async () => {
    const updateMany = vi.fn();
    const { deps: d } = deps({ targetAccount: { updateMany } });
    expect(await accountUpdate(d, { spaceId: "ws", id: "acc-1", stage: "in_crm" })).toEqual({
      error: expect.stringContaining("in_crm"),
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("updates domain, cnpj, size, city, and state on an account", async () => {
    const updated = accountRow({
      id: "acc-1",
      domain: "acme.com.br",
      cnpj: "13.266.729/0001-56",
      size: "Média",
      city: "São Paulo",
      state: "SP",
    });
    const updateMany = vi.fn(async () => ({ count: 1 }));
    // No other account of the space has the site; the account itself is read back.
    const findFirst = vi.fn(async (args: { where: { NOT?: unknown } }) =>
      args.where.NOT ? null : updated,
    );
    const { deps: d, onAccountChange } = deps({
      targetAccount: { updateMany, findFirst },
    });
    const result = await accountUpdate(d, {
      spaceId: "ws",
      id: "acc-1",
      domain: "acme.com.br",
      cnpj: "13.266.729/0001-56",
      size: "Média",
      city: "São Paulo",
      state: "SP",
    });
    expect(result).toMatchObject({
      account: {
        domain: "acme.com.br",
      },
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { spaceId: "ws", id: "acc-1" },
        data: expect.objectContaining({
          domain: "acme.com.br",
          legalIdentifier: "13266729000156",
        }),
      }),
    );
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });

  it("rejects updating cnpj if homonima match fails confidence check", async () => {
    const existing = accountRow({
      name: "Acme Tecnologia",
      domain: "acme.com.br",
      state: "SP",
    });
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => existing);
    const { deps: d } = deps({
      targetAccount: { updateMany, findFirst },
    });
    const result = await accountUpdate(d, {
      spaceId: "ws",
      id: "acc-1",
      domain: "different-company.com.br",
      cnpj: "00.000.000/0001-91",
      state: "RJ",
    });
    expect(result).toMatchObject({
      error: expect.any(String),
    });
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("accountList", () => {
  it("pages the list from 50 on", async () => {
    const rows = Array.from({ length: 51 }, (_, index) =>
      accountRow({ id: `acc-${index}`, createdAt: new Date(NOW.getTime() - index * 1000) }),
    );
    const findMany = vi.fn(async () => rows);
    const { deps: d } = deps({ targetAccount: { findMany } });
    const first = (await accountList(d, { spaceId: "ws" })) as {
      accounts: unknown[];
      nextCursor?: string;
    };
    expect(first.accounts).toHaveLength(50);
    expect(first.nextCursor).toBeTruthy();
    const call = findMany.mock.calls[0] as unknown as [
      { take: number; where: { spaceId: string } },
    ];
    expect(call[0].take).toBe(51);
    expect(call[0].where.spaceId).toBe("ws");
    await accountList(d, { spaceId: "ws", cursor: first.nextCursor });
    const second = findMany.mock.calls[1] as unknown as [{ where: { AND?: unknown } }];
    expect(second[0].where.AND).toBeDefined();
  });

  it("never lists archived accounts", async () => {
    const findMany = vi.fn(async () => []);
    const { deps: d } = deps({ targetAccount: { findMany } });
    await accountList(d, { spaceId: "ws" });
    const call = findMany.mock.calls[0] as unknown as [{ where: { archivedAt: unknown } }];
    expect(call[0].where.archivedAt).toBeNull();
  });

  it("rejects a broken cursor with an error text", async () => {
    const { deps: d } = deps({ targetAccount: { findMany: vi.fn() } });
    expect(await accountList(d, { spaceId: "ws", cursor: "nonsense" })).toEqual({
      error: "cursor is invalid.",
    });
  });
});

describe("contacts", () => {
  const contactRow = {
    id: "c-1",
    spaceId: "ws",
    accountId: "acc-1",
    name: "Rita",
    role: "CFO",
    email: "rita@acme.example",
    phone: "+55 11 99999-0000",
    linkedinUrl: "https://linkedin.example/in/rita",
    createdAt: NOW,
    updatedAt: NOW,
    account: { name: "Acme" },
  };

  it("lists a account's contacts with email, phone and LinkedIn", async () => {
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findMany: vi.fn(async () => [contactRow]) },
    });
    const result = await contactList(d, { spaceId: "ws", accountId: "acc-1" });
    expect(result).toMatchObject({
      contacts: [
        {
          name: "Rita",
          email: "rita@acme.example",
          phone: "+55 11 99999-0000",
          linkedinUrl: "https://linkedin.example/in/rita",
          accountName: "Acme",
        },
      ],
    });
  });

  it("adds a contact as a suggested role", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...contactRow,
      ...data,
      id: "c-2",
    }));
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
        create,
      },
    });
    const result = await contactAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Paulo",
      committeeRole: "decision_maker",
      ...creator,
    });
    expect(result).toMatchObject({
      contact: { committeeRole: "decision_maker", committeeStatus: "suggested" },
    });
    expect(
      await contactAdd(d, {
        spaceId: "ws",
        accountId: "acc-1",
        name: "Paulo",
        committeeRole: "king",
        ...creator,
      }),
    ).toEqual({ error: expect.stringContaining("committeeRole") });
  });

  it("refuses to list the contacts of another space's account", async () => {
    const findMany = vi.fn();
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => null) },
      targetContact: { findMany },
    });
    expect(await contactList(d, { spaceId: "ws", accountId: "foreign" })).toEqual({
      error: "Account not found.",
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("adds a contact and returns the existing one for the same e-mail", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findFirst: vi.fn(async () => contactRow), create },
    });
    const result = await contactAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Other",
      email: "RITA@acme.example",
      ...creator,
    });
    expect(result).toMatchObject({ contact: { id: "c-1", name: "Rita" } });
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects generic contact names such as Atendimento or generic email prefixes", async () => {
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findFirst: vi.fn(async () => null), create: vi.fn() },
    });
    expect(
      await contactAdd(d, {
        spaceId: "ws",
        accountId: "acc-1",
        name: "Atendimento — Barbearia Estilo",
        ...creator,
      }),
    ).toEqual({
      error: "Enter a person's name, not a generic department or email.",
    });
    expect(
      await contactAdd(d, {
        spaceId: "ws",
        accountId: "acc-1",
        name: "contato@empresa.com.br",
        ...creator,
      }),
    ).toEqual({
      error: "Enter a person's name, not a generic department or email.",
    });
  });
});

describe("signalAdd", () => {
  it("adds a signal dated now by default and keeps a given date", async () => {
    const create = vi.fn(
      async ({ data }: { data: { firedAt: Date; phrase: string; source: string | null } }) => ({
        id: "s-1",
        ...data,
      }),
    );
    const { deps: d, onAccountChange } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: { create },
    });
    const before = Date.now();
    const now = (await signalAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      phrase: "Opened 3 jobs",
      ...creator,
    })) as {
      signal: { firedAt: string };
    };
    expect(new Date(now.signal.firedAt).getTime()).toBeGreaterThanOrEqual(before);
    const dated = (await signalAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      phrase: "Funding round",
      firedAt: "2026-10-01T00:00:00.000Z",
      ...creator,
    })) as { signal: { firedAt: string } };
    expect(dated.signal.firedAt).toBe("2026-10-01T00:00:00.000Z");
    expect(onAccountChange).toHaveBeenCalledTimes(2);
  });

  it("refuses an account of another space and a missing phrase", async () => {
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => null) },
      targetAccountSignal: { create: vi.fn() },
    });
    expect(
      await signalAdd(d, { spaceId: "ws", accountId: "foreign", phrase: "x", ...creator }),
    ).toEqual({ error: "Account not found." });
    expect(
      await signalAdd(d, { spaceId: "ws", accountId: "acc-1", phrase: " ", ...creator }),
    ).toEqual({ error: expect.stringContaining("phrase") });
  });

  it("does not create a signal when phrase is a CNPJ/registry lookup, and enriches account instead", async () => {
    const create = vi.fn();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () =>
      accountRow({
        id: "acc-1",
        domain: null,
        legalIdentifier: null,
      }),
    );
    const { deps: d } = deps({
      targetAccount: { findFirst, updateMany },
      targetAccountSignal: {
        create,
        findFirst: vi.fn(async () => null),
      },
    });
    const result = await signalAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      phrase: "CNPJ: 13.266.729/0001-56",
      ...creator,
    });
    expect(result).toMatchObject({
      duplicate: true,
    });
    expect(create).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-1", spaceId: "ws" },
        data: expect.objectContaining({ legalIdentifier: "13266729000156" }),
      }),
    );
  });
});

describe("interactionAdd", () => {
  it("adds an interaction dated now by default", async () => {
    const create = vi.fn(
      async ({ data }: { data: { occurredAt: Date; kind: string; note: string | null } }) => ({
        id: "i-1",
        ...data,
      }),
    );
    const { deps: d, onAccountChange } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetInteraction: { create },
      targetSequence: { findMany: vi.fn(async () => []), updateMany: vi.fn() },
    });
    const before = Date.now();
    const result = (await interactionAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      kind: "call",
      note: "Asked for a quote",
      ...creator,
    })) as { interaction: { occurredAt: string; kind: string } };
    expect(result.interaction.kind).toBe("call");
    expect(new Date(result.interaction.occurredAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(onAccountChange).toHaveBeenCalledTimes(1);
  });

  it("writes a note down as the bot's, and a note pauses no sequence", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-1",
      occurredAt: new Date(),
      ...data,
    }));
    const updateMany = vi.fn();
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetInteraction: { create },
      targetSequence: { updateMany },
    });
    const result = (await interactionAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      kind: "note",
      note: "Heard at the event they are hiring",
      ...creator,
    })) as { interaction: { kind: string; origin: string } };
    expect(result.interaction).toMatchObject({ kind: "note", origin: "bot" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("refuses a contact that belongs to another account", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: { findFirst: vi.fn(async () => null) },
      targetInteraction: { create },
    });
    expect(
      await interactionAdd(d, {
        spaceId: "ws",
        accountId: "acc-1",
        contactId: "c-foreign",
        kind: "email_sent",
        ...creator,
      }),
    ).toEqual({ error: "Contact not found on this account." });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses an unknown kind, an archived account and a missing account", async () => {
    const archived = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: NOW })) },
      targetInteraction: { create: vi.fn() },
    });
    expect(
      await interactionAdd(archived.deps, {
        spaceId: "ws",
        accountId: "acc-1",
        kind: "call",
        ...creator,
      }),
    ).toEqual({ error: "Account is archived." });
    expect(
      await interactionAdd(archived.deps, {
        spaceId: "ws",
        accountId: "acc-1",
        kind: "carrier-pigeon",
        ...creator,
      }),
    ).toEqual({ error: expect.stringContaining("kind") });
    const missing = deps({ targetAccount: { findFirst: vi.fn(async () => null) } });
    expect(
      await interactionAdd(missing.deps, {
        spaceId: "ws",
        accountId: "foreign",
        kind: "call",
        ...creator,
      }),
    ).toEqual({ error: "Account not found." });
  });

  it("extracts website/domain, CNPJ and porte from interaction note and enriches empty fields on account", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-1",
      occurredAt: new Date(),
      ...data,
    }));
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () =>
      accountRow({
        id: "acc-1",
        domain: null,
        legalIdentifier: null,
        registryData: null,
        location: null,
      }),
    );
    const { deps: d } = deps({
      targetAccount: { findFirst, updateMany },
      targetInteraction: { create },
    });
    const result = await interactionAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      kind: "note",
      note: "Enriquecimento: site https://hotmart.com, CNPJ 13.266.729/0001-56, porte Grande Empresa",
      ...creator,
    });
    expect(result).toMatchObject({ interaction: { kind: "note" } });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-1", spaceId: "ws" },
        data: expect.objectContaining({
          domain: "hotmart.com",
          legalIdentifier: "13266729000156",
          registryData: expect.objectContaining({ size: "Grande Empresa" }),
        }),
      }),
    );
  });

  it("does not overwrite filled fields, nor attach a CNPJ that comes with a different site, when enriching from a note", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-1",
      occurredAt: new Date(),
      ...data,
    }));
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () =>
      accountRow({
        id: "acc-1",
        domain: "original.com",
        legalIdentifier: null,
        registryData: { legalName: "Acme", status: "ATIVA", size: "Pequena" },
        location: { city: "Belo Horizonte", state: "MG" },
      }),
    );
    const { deps: d } = deps({
      targetAccount: { findFirst, updateMany },
      targetInteraction: { create },
    });
    await interactionAdd(d, {
      spaceId: "ws",
      accountId: "acc-1",
      kind: "note",
      note: "Site: https://novo.com, CNPJ: 13.266.729/0001-56, porte Grande",
      ...creator,
    });
    // The note names another site than the account's: it may be another company of the same name, so the CNPJ is
    // left empty to be confirmed, and nothing already filled is overwritten.
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("interactionList", () => {
  it("lists an account's interactions newest first", async () => {
    const findMany = vi.fn(async () => [
      { id: "i-2", accountId: "acc-1", contactId: null, kind: "call", occurredAt: NOW, note: null },
    ]);
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetInteraction: { findMany },
    });
    const result = (await interactionList(d, {
      spaceId: "ws",
      userId: "u-1",
      accountId: "acc-1",
    })) as {
      interactions: { id: string }[];
    };
    expect(result.interactions.map((item) => item.id)).toEqual(["i-2"]);
    // The bot reads only what the person it works for may read.
    expect((findMany.mock.calls[0] as unknown as [{ where: unknown }])[0].where).toMatchObject({
      OR: [{ viaUserId: null }, { viaUserId: "u-1" }, { account: { assignedUserId: "u-1" } }],
    });
    expect(await interactionList(d, { spaceId: "ws", userId: "u-1", accountId: " " })).toEqual({
      error: "accountId is required.",
    });
  });
});

describe("accountMarkInCrm", () => {
  it("marks the account and keeps the first date", async () => {
    const first = new Date("2026-10-01T00:00:00.000Z");
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(accountRow({ stage: "meeting", sentToCrmAt: first }))
      .mockResolvedValue(accountRow({ stage: "in_crm", crmName: "HubSpot", sentToCrmAt: first }));
    const { deps: d, onAccountChange } = deps({ targetAccount: { findFirst, updateMany } });
    const result = await accountMarkInCrm(d, {
      spaceId: "ws",
      accountId: "acc-1",
      crm: "HubSpot",
      url: "https://app.example/c/1",
    });
    expect(result).toMatchObject({ account: { stage: "in_crm" } });
    const args = updateMany.mock.calls[0] as unknown as [{ data: { sentToCrmAt: Date } }];
    expect(args[0].data.sentToCrmAt).toEqual(first);
    expect(onAccountChange).toHaveBeenCalledTimes(1);
  });

  it("refuses a missing CRM name, a bad link and an account of another space", async () => {
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => null), updateMany: vi.fn() },
    });
    expect(await accountMarkInCrm(d, { spaceId: "ws", accountId: "acc-1", crm: " " })).toEqual({
      error: expect.stringContaining("crmName"),
    });
    expect(
      await accountMarkInCrm(d, { spaceId: "ws", accountId: "acc-1", crm: "HubSpot", url: "nope" }),
    ).toEqual({ error: expect.stringContaining("crmUrl") });
    expect(
      await accountMarkInCrm(d, { spaceId: "ws", accountId: "foreign", crm: "HubSpot" }),
    ).toEqual({
      error: "Account not found.",
    });
  });
});

describe("discoveryPropose", () => {
  const empty = () => ({ findFirst: vi.fn(async () => null) });
  const candidateRow = (data: Record<string, unknown>) => ({
    id: "cand-1",
    status: "new",
    createdAt: NOW,
    location: null,
    accountId: null,
    legalIdentifier: null,
    segment: null,
    reason: null,
    domain: null,
    ...data,
  });

  it("proposes the company with what the bot knows, as a bot's proposal", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => candidateRow(data));
    const { deps: d } = deps({
      discoveryExclusion: empty(),
      targetAccount: empty(),
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    const result = await discoveryPropose(d, {
      spaceId: "ws",
      name: "Acme Cargas",
      domain: "acme.example",
      cnpj: "11.222.333/0001-81",
      reason: "Importa pelo porto de Santos",
      city: "Santos",
      state: "SP",
      ...creator,
    });
    expect(result).toEqual({ result: "added", candidateId: "cand-1" });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: "bot",
        createdByBotId: "bot-1",
        cnpjRoot: "11222333",
        location: expect.objectContaining({ city: "Santos", state: "SP" }),
      }),
    });
  });

  it("tells the bot when the company is excluded, so it stops proposing it", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      discoveryExclusion: { findFirst: vi.fn(async () => ({ id: "x" })) },
      targetAccount: empty(),
      discoveryCandidate: { findFirst: vi.fn(), create },
    });
    expect(
      await discoveryPropose(d, {
        spaceId: "ws",
        name: "Acme",
        domain: "acme.example",
        cnpj: "11.222.333/0001-81",
        ...creator,
      }),
    ).toEqual({ result: "excluded" });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a company without a valid CNPJ, so a list from memory or the web never gets in", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      discoveryExclusion: empty(),
      targetAccount: empty(),
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    for (const cnpj of [undefined, "11.222.333/0001-82", "123"]) {
      const result = await discoveryPropose(d, {
        spaceId: "ws",
        name: "Marca Famosa",
        domain: "marca.example",
        ...(cnpj ? { cnpj } : {}),
        ...creator,
      });
      expect(result).toMatchObject({
        error: "A company needs its CNPJ to be proposed.",
        stop: true,
      });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a valid CNPJ the Federal Revenue's data does not hold as active", async () => {
    const create = vi.fn();
    const { deps: d } = deps({
      // A tagged query: the base is imported for all of Brazil, and does not hold this CNPJ.
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
        strings.join("").includes("cnpj_base_imports") ? [{ states: [] }] : [],
      ),
      discoveryExclusion: empty(),
      targetAccount: empty(),
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    const result = await discoveryPropose(d, {
      spaceId: "ws",
      name: "Inativa",
      cnpj: "11.222.333/0001-81",
      ...creator,
    });
    expect(result).toMatchObject({ stop: true });
    expect(String((result as { error: string }).error)).toContain("not an active company");
    expect(create).not.toHaveBeenCalled();
  });

  it("explains an invalid site instead of storing the company", async () => {
    const { deps: d } = deps({});
    expect(
      await discoveryPropose(d, {
        spaceId: "ws",
        name: "Acme",
        domain: "acme",
        cnpj: "11.222.333/0001-81",
        ...creator,
      }),
    ).toEqual({ error: "domain must look like acme.com." });
  });

  it("has no place for a person's data: only company fields are read", async () => {
    const { builtinAgentTools } = await import("./builtin-tools.js");
    const tool = builtinAgentTools.find((item) => item.name === "discovery_propose");
    if (!tool) throw new Error("discovery_propose is not registered");
    const properties = Object.keys(
      (tool.inputSchema as { properties: Record<string, unknown> }).properties,
    );
    expect(properties.sort()).toEqual([
      "city",
      "cnpj",
      "domain",
      "name",
      "postalCode",
      "reason",
      "segment",
      "state",
    ]);
  });
});

describe("discoveryRoundCreate", () => {
  const created = (data: Record<string, unknown>) => ({
    id: "round-1",
    createdAt: NOW,
    nextRunAt: null,
    runRequestedAt: null,
    leaseUntil: null,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunFound: 0,
    createdByUserId: "user-1",
    ...data,
  });

  it("drafts the search off and manual, so a bot can never spend credits by itself", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => created(data));
    const { deps: d } = deps({ discoveryRound: { create } });
    const result = await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Logística PE",
      query: "transportadoras de carga refrigerada",
      state: "pe",
      maxResults: 15,
      ...creator,
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        enabled: false,
        frequency: "manual",
        nextRunAt: null,
        maxResults: 15,
        createdByBotId: "bot-1",
        criteria: expect.objectContaining({
          query: "transportadoras de carga refrigerada",
          state: "PE",
          country: "BR",
        }),
      }),
    });
    expect(result).toMatchObject({ round: { name: "Logística PE", enabled: false } });
  });

  it("keeps each filter the person chose in its own field, so the run applies it", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => created(data));
    const { deps: d } = deps({ discoveryRound: { create } });
    await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Advocacia ME/EPP com site",
      state: "SP",
      filters: {
        cnaes: ["6911-7/01"],
        cities: ["São Paulo - SP"],
        sizes: ["me", "epp"],
        hasWebsite: true,
        hasPhone: true,
      },
      ...creator,
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        criteria: expect.objectContaining({
          cnaes: ["6911701"],
          cities: ["São Paulo - SP"],
          sizes: ["me", "epp"],
          hasWebsite: true,
          hasPhone: true,
          state: "SP",
          country: "BR",
        }),
      }),
    });
  });

  it("keeps the model's role plan when it checks out against the roles, and drops one of another family", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => created(data));
    const { deps: d } = deps({ discoveryRound: { create } });
    const round = {
      spaceId: "ws",
      name: "SDRs em SP",
      state: "SP",
      signal: "abertura-de-vagas",
      jobRoles: ["SDR"],
      ...creator,
    };
    await discoveryRoundCreate(d, {
      ...round,
      rolePlan: { family: "sales", terms: ["SDR", "pré-vendas", "desenvolvedor"], negatives: [] },
    });
    const criteriaOf = (call: number) =>
      (create.mock.calls[call]?.[0] as { data: { criteria: Record<string, unknown> } } | undefined)
        ?.data.criteria;
    const saved = criteriaOf(0);
    expect(saved?.rolePlan).toMatchObject({ family: "sales", terms: ["SDR", "pré-vendas"] });

    await discoveryRoundCreate(d, {
      ...round,
      rolePlan: { family: "technology", terms: ["desenvolvedor"], negatives: [] },
    });
    const dropped = criteriaOf(1);
    expect(dropped?.rolePlan).toBeUndefined();
  });

  it("explains a search that describes nothing, without saving it", async () => {
    const create = vi.fn();
    const { deps: d } = deps({ discoveryRound: { create } });
    const result = await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Vazia",
      state: "PE",
      ...creator,
    });
    expect(result).toHaveProperty("error");
    expect(create).not.toHaveBeenCalled();
  });

  it("creates a search by buying signal with job roles", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => created(data));
    const { deps: d } = deps({ discoveryRound: { create } });
    const result = await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Vagas Compras",
      signal: "abertura-de-vagas",
      jobRoles: ["Analista de compras"],
      ...creator,
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        criteria: expect.objectContaining({
          signal: "abertura-de-vagas",
          jobRoles: ["Analista de compras"],
          country: "BR",
        }),
      }),
    });
    expect(result).toMatchObject({ round: { name: "Vagas Compras" } });
  });

  it("refuses an unsupported signal without saving it", async () => {
    const create = vi.fn();
    const { deps: d } = deps({ discoveryRound: { create } });
    const result = await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Sinal Ruim",
      signal: "inexistente",
      ...creator,
    });
    expect(result).toHaveProperty("error");
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a job-postings search without job roles", async () => {
    const create = vi.fn();
    const { deps: d } = deps({ discoveryRound: { create } });
    const result = await discoveryRoundCreate(d, {
      spaceId: "ws",
      name: "Vagas Sem Cargo",
      signal: "abertura-de-vagas",
      ...creator,
    });
    expect(result).toEqual({ error: "A job-postings search needs at least one role in jobRoles." });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("running a company search from a bot", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "round-1",
    name: "Logística PE",
    criteria: { query: "transportadoras", via: "data_service", country: "BR" },
    frequency: "manual",
    maxResults: 10,
    enabled: true,
    nextRunAt: null,
    runRequestedAt: null,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunFound: 0,
    lastRunStats: null,
    createdByBotId: null,
    createdAt: NOW,
    ...over,
  });
  const world = (rounds: unknown[], updateMany = vi.fn(async () => ({ count: 1 }))) =>
    deps({
      discoveryRound: { findMany: vi.fn(async () => rounds), updateMany, findFirst: vi.fn() },
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      platformCreditEntry: { groupBy: vi.fn(async () => []) },
      platformCreditAccount: { findUnique: vi.fn(async () => null) },
    });

  it("lists each search with what a run costs and keeps, and the credits the workspace has", async () => {
    const { deps: d } = world([row()]);
    const result = await discoveryRoundList(d, { spaceId: "ws" });
    expect(result.creditsAvailable).toBe(1000);
    expect(result.rounds).toEqual([
      expect.objectContaining({
        id: "round-1",
        name: "Logística PE",
        creditsPerRun: 10,
        maxCompanies: 10,
        enabled: true,
      }),
    ]);
  });

  it("asks for a run only with the numbers the card showed, and the worker takes it from there", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { deps: d } = world([row()], updateMany);
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      roundId: "round-1",
      credits: 10,
      maxCompanies: 10,
    });
    expect(result).toMatchObject({
      ok: true,
      roundId: "round-1",
      since: expect.any(String),
      view: "/app/contas?tab=discovery",
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "round-1", spaceId: "ws" },
        data: { runRequestedAt: expect.any(Date) },
      }),
    );
  });

  it("resolves and runs a saved search by name with alreadyConfirmed flag without confirmation card", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { deps: d } = world([row({ name: "SDR em São Paulo" })], updateMany);
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      name: "SDR em São Paulo",
      alreadyConfirmed: true,
    });
    expect(result).toMatchObject({
      ok: true,
      name: "SDR em São Paulo",
      view: "/app/contas?tab=discovery",
    });
    expect(updateMany).toHaveBeenCalled();
  });

  it("handles absent or NaN credits/maxCompanies by falling back to the saved row values", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { deps: d } = world([row({ name: "RevOps Brasil", maxResults: 20 })], updateMany);
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      name: "RevOps Brasil",
      credits: Number(undefined) as unknown as number, // NaN
      maxCompanies: Number(undefined) as unknown as number, // NaN
    });
    expect(result).toMatchObject({
      ok: true,
      name: "RevOps Brasil",
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "round-1", spaceId: "ws" },
      }),
    );
  });

  it("matches saved search by name case- and accent-insensitively", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { deps: d } = world([row({ name: "Logística São Paulo" })], updateMany);
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      name: "logistica sao paulo",
    });
    expect(result).toMatchObject({
      ok: true,
      name: "Logística São Paulo",
    });
  });

  it("returns candidate list when multiple searches match partially instead of picking the first", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { deps: d } = world(
      [row({ id: "r-1", name: "Vendas São Paulo" }), row({ id: "r-2", name: "Vendas Campinas" })],
      updateMany,
    );
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      name: "Vendas",
    });
    expect(result).toEqual({
      error:
        "More than one saved search matches “Vendas”: Vendas São Paulo, Vendas Campinas. Ask the person which one they want to run.",
      candidates: ["Vendas São Paulo", "Vendas Campinas"],
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("does not execute in the request; the worker wakes from the saved run request", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const runDiscovery = vi.fn(async () => {});
    const onAccountChange = vi.fn(async () => {});
    const { deps: d } = world([row()], updateMany);
    (
      d as unknown as {
        runDiscovery: typeof runDiscovery;
        onAccountChange?: typeof onAccountChange;
      }
    ).runDiscovery = runDiscovery;
    (d as unknown as { onAccountChange?: typeof onAccountChange }).onAccountChange =
      onAccountChange;
    const result = await discoveryRoundRun(d, {
      spaceId: "ws",
      roundId: "round-1",
      credits: 10,
      maxCompanies: 10,
    });
    expect(result).toMatchObject({ ok: true, status: "running" });
    expect(runDiscovery).not.toHaveBeenCalled();
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });

  it("refuses a run whose numbers are not the real ones, so a card can never understate the cost", async () => {
    const updateMany = vi.fn();
    const { deps: d } = world([row()], updateMany);
    expect(
      await discoveryRoundRun(d, {
        spaceId: "ws",
        roundId: "round-1",
        credits: 1,
        maxCompanies: 10,
      }),
    ).toHaveProperty("error");
    expect(
      await discoveryRoundRun(d, {
        spaceId: "ws",
        roundId: "round-1",
        credits: 10,
        maxCompanies: 99,
      }),
    ).toHaveProperty("error");
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("says when the search is unknown or already waiting, and asks for nothing", async () => {
    const updateMany = vi.fn();
    const { deps: d } = world([row({ runRequestedAt: NOW })], updateMany);
    expect(
      await discoveryRoundRun(d, { spaceId: "ws", roundId: "nope", credits: 10, maxCompanies: 10 }),
    ).toHaveProperty("error");
    expect(
      await discoveryRoundRun(d, {
        spaceId: "ws",
        roundId: "round-1",
        credits: 10,
        maxCompanies: 10,
      }),
    ).toEqual({
      error: "This search is already waiting to run.",
    });
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("accountsExport and accountsImport", () => {
  it("exports filtered accounts and contacts to a CSV artifact with formula injection neutralized", async () => {
    const stored = new Map<string, Uint8Array>();
    const publish = vi.fn(async () => undefined);
    const { deps: d } = deps({
      targetAccount: {
        findMany: vi.fn(async () => [
          accountRow({
            id: "acc-1",
            name: "=EVIL()",
            domain: "evil.example",
            fit: "fit",
          }),
        ]),
      },
      targetContact: {
        findMany: vi.fn(async () => [
          {
            id: "c-1",
            accountId: "acc-1",
            account: { id: "acc-1", name: "=EVIL()" },
            spaceId: "ws",
            name: "Maria",
            role: "CEO",
            email: "maria@evil.example",
            phone: "+55 11 9",
            linkedinUrl: null,
            photo: null,
            provenance: null,
            committeeRole: null,
            committeeStatus: null,
            discardedAt: null,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ]),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          $queryRaw: vi.fn(async () => []),
          artifact: {
            findFirst: vi.fn(async () => null),
            create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
              id: "art-exp-1",
              ...data,
            })),
          },
        }),
      ),
    });
    (d as unknown as { artifacts: unknown }).artifacts = {
      put: vi.fn(async ({ bytes }: { bytes: Uint8Array }) => {
        stored.set("blob-exp", bytes);
        return { id: "blob-exp" };
      }),
    };

    const result = await accountsExport(d, {
      spaceId: "ws",
      userId: "user-1",
      botId: "bot-1",
      runId: "run-1",
      executionId: "exec-exp-1",
      format: "csv",
      publish,
    });
    expect(result).toMatchObject({
      ok: true,
      artifactId: "art-exp-1",
      format: "csv",
      accountCount: 1,
      contactCount: 1,
    });
    expect(publish).toHaveBeenCalledOnce();
    const text = new TextDecoder().decode(stored.get("blob-exp"));
    expect(text).toContain("'=EVIL()");
    expect(text).toContain("Maria");
  });

  it("defaults accountsImport to dryRun without mutating the database, then imports when dryRun=false", async () => {
    const createAccountMock = vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
      accountRow({ id: "acc-new", ...data }),
    );
    const { deps: d, onAccountChange } = deps({
      targetAccount: {
        findFirst: vi.fn(async ({ where }: { where: { domain?: string } }) =>
          where.domain === "existing.example" ? { id: "acc-existing" } : null,
        ),
        create: createAccountMock,
      },
      targetContact: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
        create: vi.fn(async () => ({ id: "c-new" })),
      },
    });
    const csvText = [
      "Company,Website,Contact,Email",
      "Existing Co,existing.example,Ana,ana@existing.example",
      "New Co,new.example,Bruno,bruno@new.example",
      "Invalid Co,bad domain,,",
    ].join("\n");

    const preview = await accountsImport(d, {
      spaceId: "ws",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      csvText,
    });
    expect(preview).toMatchObject({
      dryRun: true,
      totalRows: 3,
      wouldCreate: 1,
      wouldSkipExisting: 1,
    });
    expect(createAccountMock).not.toHaveBeenCalled();
    expect(onAccountChange).not.toHaveBeenCalled();

    const committed = await accountsImport(d, {
      spaceId: "ws",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      csvText,
      dryRun: false,
    });
    expect(committed).toMatchObject({
      dryRun: false,
      created: 1,
      existing: 1,
    });
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });
});

describe("accountNextStep", () => {
  it("sets and clears nextStepAt and nextStepNote on an account", async () => {
    let row = accountRow({ nextStepAt: null, nextStepNote: null });
    const updateMany = vi.fn(
      async ({ data }: { data: { nextStepAt?: Date | null; nextStepNote?: string | null } }) => {
        if (data.nextStepAt !== undefined) row = { ...row, nextStepAt: data.nextStepAt };
        if (data.nextStepNote !== undefined) row = { ...row, nextStepNote: data.nextStepNote };
        return { count: 1 };
      },
    );
    const { deps: d, onAccountChange } = deps({
      targetAccount: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) =>
          where.id === "acc-1" && where.spaceId === "ws" ? row : null,
        ),
        updateMany,
      },
    });
    const setRes = (await accountNextStep(d, {
      spaceId: "ws",
      accountId: "acc-1",
      nextStepAt: "2026-11-25",
      nextStepNote: "Ligar para Maria às 14h",
    })) as { account: { nextStepAt: string; nextStepNote: string } };
    expect(setRes.account.nextStepAt.startsWith("2026-11-25")).toBe(true);
    expect(setRes.account.nextStepNote).toBe("Ligar para Maria às 14h");
    expect(onAccountChange).toHaveBeenCalledWith("ws");

    const cleared = (await accountNextStep(d, {
      spaceId: "ws",
      accountId: "acc-1",
      nextStepAt: null,
      nextStepNote: null,
    })) as { account: { nextStepAt: string | null; nextStepNote: string | null } };
    expect(cleared.account.nextStepAt).toBeNull();
    expect(cleared.account.nextStepNote).toBeNull();
  });
});

describe("accountGet & signalList", () => {
  it("returns full account dossier by cnpj via accountGet", async () => {
    const fullRow = accountRow({
      id: "acc-opah",
      name: "Opah IT Consulting",
      legalIdentifier: "12345678000195",
      domain: "opah.com.br",
      registryData: null,
      location: null,
      enrichedAt: null,
      enrichmentJson: null,
      inCrmAt: null,
    });
    const contactRow = {
      id: "ct-1",
      spaceId: "ws",
      accountId: "acc-opah",
      name: "Ana Silva",
      role: "CTO",
      roleLevel: "c_level",
      email: "ana@opah.com.br",
      emailStatus: "valid",
      phone: null,
      phoneHasWhatsapp: null,
      linkedinUrl: "https://linkedin.com/in/anasilva",
      source: "apollo",
      discardedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      account: { name: "Opah IT Consulting" },
    };
    const signalRow = {
      id: "sig-1",
      spaceId: "ws",
      accountId: "acc-opah",
      typeId: "vaga-cargo-alvo",
      kind: "hiring",
      title: "Vaga Engenheiro Senior",
      summary: "Contratação aberta",
      source: "gupy",
      sourceUrl: "https://opah.gupy.io/job/1",
      firedAt: NOW,
      createdAt: NOW,
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
    };
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => fullRow),
      },
      targetContact: {
        findMany: vi.fn(async () => [contactRow]),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => [signalRow]),
      },
      targetInteraction: {
        findMany: vi.fn(async () => []),
      },
      targetSequence: {
        findMany: vi.fn(async () => [
          {
            id: "seq-1",
            name: "Outbound CTO",
            status: "draft",
            createdAt: NOW,
            updatedAt: NOW,
          },
        ]),
      },
    });
    const res = await accountGet(d, { spaceId: "ws", cnpj: "12.345.678/0001-95" });
    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.account.id).toBe("acc-opah");
      expect(res.contacts).toHaveLength(1);
      expect(res.signals).toHaveLength(1);
      expect(res.signals[0]?.typeId).toBe("vaga-cargo-alvo");
      expect(res.sequences).toHaveLength(1);
    }
  });

  it("lists signals with account metadata via signalList", async () => {
    const { deps: d } = deps({
      targetAccountSignal: {
        findMany: vi.fn(async () => [
          {
            id: "sig-1",
            spaceId: "ws",
            accountId: "acc-opah",
            typeId: "licitacoes",
            kind: "tender",
            title: "Edital PNCP",
            summary: "Serviços de TI",
            source: "pncp",
            sourceUrl: "https://pncp.gov.br/1",
            firedAt: NOW,
            createdAt: NOW,
            createdByBotId: "bot-1",
            createdByUserId: "user-1",
            account: { name: "Opah IT" },
          },
        ]),
      },
    });
    const res = await signalList(d, { spaceId: "ws", typeId: "licitacoes", sinceDays: 30 });
    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.count).toBe(1);
      expect(res.signals[0]).toMatchObject({
        accountName: "Opah IT",
        typeId: "licitacoes",
      });
    }
  });
});
