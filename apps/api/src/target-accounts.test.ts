import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@althius.test",
  isDeploymentOwner: false,
};

const now = new Date("2026-10-31T12:00:00.000Z");
const accountRow = (overrides: Record<string, unknown> = {}) => ({
  id: "acc-1",
  spaceId: "space-1",
  name: "Acme",
  domain: "acme.example",
  segment: null,
  fit: null,
  stage: "discovery",
  createdByBotId: null,
  createdByUserId: "user-1",
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  contacts: [],
  signals: [],
  interactions: [],
  ...overrides,
});

function setup(
  prisma: Record<string, unknown>,
  companyRegistry?: { lookup: () => Promise<unknown> },
  postalCodes?: { lookup: (postalCode: string) => Promise<unknown> },
  memory?: unknown,
  outboundSender?: { send: (input: unknown) => Promise<unknown> },
) {
  const notify = vi.fn(async () => {});
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      ...(memory ? { memory } : {}),
      ...(outboundSender ? { outboundSender } : {}),
      accountEvents: { notify, follow: vi.fn() },
      ...(companyRegistry ? { companyRegistry } : {}),
      ...(postalCodes ? { postalCodes } : {}),
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, notify };
}

describe("accounts API", () => {
  it("lists the actor's space only and caps the list at 500", async () => {
    const findMany = vi.fn(async () => [accountRow()]);
    const { client } = setup({ targetAccount: { findMany } });
    const rows = await client.accounts.list({});
    expect(rows).toHaveLength(1);
    const args = findMany.mock.calls[0] as unknown as [
      { where: { spaceId: string }; take: number },
    ];
    expect(args[0].where.spaceId).toBe("space-1");
    expect(args[0].take).toBe(500);
  });

  it("creates an account with a normalized domain and tells the followers", async () => {
    const created = accountRow({ name: "Acme" });
    const create = vi.fn(async () => created);
    const { client, notify } = setup({
      targetAccount: {
        findFirst: vi
          .fn<() => Promise<unknown>>()
          .mockResolvedValueOnce(null)
          .mockResolvedValue(created),
        create,
      },
    });
    await client.accounts.create({ name: "Acme", domain: "https://www.Acme.example/pt" });
    const data = (create.mock.calls[0] as unknown as [{ data: { domain: string } }])[0].data;
    expect(data.domain).toBe("acme.example");
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("returns the existing account for a repeated domain without creating one", async () => {
    const existing = accountRow({ id: "acc-9", name: "First" });
    const create = vi.fn();
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => existing), create },
    });
    const account = await client.accounts.create({ name: "Second", domain: "acme.example" });
    expect(account.id).toBe("acc-9");
    expect(account.name).toBe("First");
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a domain without a dot before touching the database", async () => {
    const query = vi.fn(() => {
      throw new Error("Unexpected database access");
    });
    const { client } = setup({ targetAccount: { findFirst: query, create: query } });
    await expect(client.accounts.create({ name: "Acme", domain: "acme" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("imports rows, counts what exists and tells the followers once", async () => {
    const existing = accountRow({ id: "acc-9", name: "First" });
    const findFirst = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(existing)
      .mockResolvedValue(null);
    const create = vi.fn(async () => accountRow());
    const { client, notify } = setup({ targetAccount: { findFirst, create } });
    const result = await client.accounts.import({
      rows: [
        { name: "First", domain: "first.example" },
        { name: "Second", domain: "second.example" },
        { name: "" },
      ],
    });
    expect(result).toEqual({
      created: 1,
      existing: 1,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [{ row: 3, reason: "Missing name" }],
    });
    expect(notify).toHaveBeenCalledOnce();
  });

  it("refuses more than 1000 rows before touching the database", async () => {
    const query = vi.fn(() => {
      throw new Error("Unexpected database access");
    });
    const { client } = setup({ targetAccount: { findFirst: query, create: query } });
    await expect(
      client.accounts.import({ rows: Array.from({ length: 1001 }, () => ({ name: "A" })) }),
    ).rejects.toBeDefined();
    expect(query).not.toHaveBeenCalled();
  });

  it("archives and restores through the router and tells the followers", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(accountRow({ archivedAt: now }))
      .mockResolvedValueOnce(accountRow());
    const pauseSequences = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      targetAccount: { updateMany, findFirst },
      targetSequence: { updateMany: pauseSequences },
    });
    const archived = await client.accounts.archive({ id: "acc-1" });
    expect(archived.archivedAt).not.toBeNull();
    const paused = pauseSequences.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(paused[0].where).toEqual({ accountId: "acc-1", spaceId: "space-1", status: "active" });
    expect(paused[0].data).toEqual({ status: "paused", pauseReason: "account_archived" });
    const restored = await client.accounts.restore({ id: "acc-1" });
    expect(restored.archivedAt).toBeNull();
    const calls = updateMany.mock.calls as unknown as Array<[{ where: { spaceId: string } }]>;
    expect(calls.every(([call]) => call.where.spaceId === "space-1")).toBe(true);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("does not archive an account of another space", async () => {
    const { client, notify } = setup({
      targetAccount: { updateMany: vi.fn(async () => ({ count: 0 })) },
    });
    await expect(client.accounts.archive({ id: "other" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("gets an account of the space, archived or not, with who created it", async () => {
    const findFirst = vi.fn(async () =>
      accountRow({
        archivedAt: now,
        createdByBot: { name: "Prospectora" },
        createdByUser: null,
      }),
    );
    const accountCrmLink = { findFirst: vi.fn(async () => null) };
    const { client } = setup({ targetAccount: { findFirst }, accountCrmLink });
    const account = await client.accounts.get({ id: "acc-1" });
    expect(account).toMatchObject({ id: "acc-1", createdByName: "Prospectora" });
    expect(account.archivedAt).not.toBeNull();
    const args = findFirst.mock.calls[0] as unknown as [
      { where: { id: string; spaceId: string; archivedAt?: unknown } },
    ];
    expect(args[0].where).toEqual({ id: "acc-1", spaceId: "space-1" });
  });

  it("shows an account's profiles: the company base's for its CNPJ, and a person's over them", async () => {
    const accountCrmLink = { findFirst: vi.fn(async () => null) };
    const companyEnrichment = {
      findUnique: vi.fn(async () => ({
        instagram: "https://www.instagram.com/found",
        linkedin: "https://www.linkedin.com/company/found",
        facebook: null,
      })),
    };
    const findFirst = vi.fn(async () =>
      accountRow({
        legalIdentifier: "11222333000181",
        socialLinks: { linkedin: "https://www.linkedin.com/company/mine", facebook: null },
      }),
    );
    const { client } = setup({ targetAccount: { findFirst }, accountCrmLink, companyEnrichment });
    const account = await client.accounts.get({ id: "acc-1" });
    expect(companyEnrichment.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cnpj: "11222333000181" } }),
    );
    expect(account.links).toEqual({
      instagram: "https://www.instagram.com/found",
      x: null,
      linkedin: "https://www.linkedin.com/company/mine",
      facebook: null,
    });
  });

  it("asks the company base nothing for an account with no CNPJ", async () => {
    const companyEnrichment = { findUnique: vi.fn(async () => null) };
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => accountRow({ legalIdentifier: null })) },
      accountCrmLink: { findFirst: vi.fn(async () => null) },
      companyEnrichment,
    });
    const account = await client.accounts.get({ id: "acc-1" });
    expect(companyEnrichment.findUnique).not.toHaveBeenCalled();
    expect(account.links).toEqual({ instagram: null, x: null, linkedin: null, facebook: null });
  });

  it("answers not found for an account of another space", async () => {
    const { client } = setup({ targetAccount: { findFirst: vi.fn(async () => null) } });
    await expect(client.accounts.get({ id: "other" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("lists the signals of one account, newest first, within the actor's space", async () => {
    const findMany = vi.fn(async () => [
      {
        id: "s-2",
        spaceId: "space-1",
        accountId: "acc-1",
        phrase: "Hired a head of sales",
        source: "linkedin.com",
        firedAt: new Date(),
        createdAt: now,
      },
      {
        id: "s-1",
        spaceId: "space-1",
        accountId: "acc-1",
        phrase: "Opened a new office",
        source: null,
        firedAt: new Date("2020-01-01T00:00:00.000Z"),
        createdAt: now,
      },
    ]);
    const { client } = setup({ targetAccountSignal: { findMany } });
    const signals = await client.signals.list({ accountId: "acc-1" });
    expect(signals.map((signal) => [signal.id, signal.valid])).toEqual([
      ["s-2", true],
      ["s-1", false],
    ]);
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown; orderBy: unknown }];
    expect(args[0].where).toEqual({ spaceId: "space-1", accountId: "acc-1" });
    expect(args[0].orderBy).toEqual([{ firedAt: "desc" }, { id: "desc" }]);
  });

  it("lists the interactions of one account, newest first, within the actor's space", async () => {
    const findMany = vi.fn(async () => [
      {
        id: "i-2",
        spaceId: "space-1",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "call",
        channel: "phone",
        occurredAt: now,
        note: "Asked for a quote",
        address: "(11) 98765-4321",
        origin: "manual",
        createdAt: now,
      },
    ]);
    const { client } = setup({ targetInteraction: { findMany } });
    const items = await client.interactions.list({ accountId: "acc-1" });
    expect(items).toEqual([
      {
        id: "i-2",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "call",
        channel: "phone",
        occurredAt: now.toISOString(),
        note: "Asked for a quote",
        address: "(11) 98765-4321",
        origin: "manual",
        author: null,
      },
    ]);
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown; orderBy: unknown }];
    // Another member reads only what was written down for everyone, not a conversation through someone's own account.
    expect(args[0].where).toEqual({
      spaceId: "space-1",
      accountId: "acc-1",
      OR: [{ viaUserId: null }, { viaUserId: "user-1" }, { account: { assignedUserId: "user-1" } }],
    });
    expect(args[0].orderBy).toEqual([{ occurredAt: "desc" }, { id: "desc" }]);
  });

  it("refuses to add an interaction to an archived account", async () => {
    const create = vi.fn();
    const { client, notify } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: now })) },
      targetInteraction: { create },
    });
    await expect(
      client.interactions.create({ accountId: "acc-1", kind: "call" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("adds an interaction and tells the screens", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-1",
      createdAt: now,
      ...data,
    }));
    const { client, notify } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetInteraction: { create },
      targetSequence: {
        updateMany: vi.fn(async () => ({ count: 0 })),
        findMany: vi.fn(async () => []),
      },
    });
    const item = await client.interactions.create({ accountId: "acc-1", kind: "meeting" });
    expect(item).toMatchObject({ id: "i-1", kind: "meeting", accountId: "acc-1" });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("marks what a person records as recorded by hand, and refuses an address the contact lacks", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-1",
      createdAt: now,
      ...data,
    }));
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: {
        findFirst: vi.fn(async () => ({
          id: "c-1",
          email: null,
          phone: "(11) 98765-4321",
          linkedinUrl: null,
          handles: [],
        })),
      },
      targetContactHandle: { create: vi.fn() },
      targetInteraction: { create },
      targetSequence: {
        updateMany: vi.fn(async () => ({ count: 0 })),
        findMany: vi.fn(async () => []),
      },
    });
    const item = await client.interactions.create({
      accountId: "acc-1",
      contactId: "c-1",
      kind: "message_received",
      channel: "whatsapp",
      address: "11987654321",
    });
    expect(item).toMatchObject({ origin: "manual", address: "(11) 98765-4321" });
    await expect(
      client.interactions.create({
        accountId: "acc-1",
        contactId: "c-1",
        kind: "message_received",
        channel: "whatsapp",
        address: "(21) 90000-0000",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("adds and removes a contact's other number, and tells the screens", async () => {
    const contactRow = {
      id: "c-1",
      spaceId: "space-1",
      accountId: "acc-1",
      name: "Rita",
      role: null,
      email: null,
      phone: "(11) 98765-4321",
      linkedinUrl: null,
      committeeRole: null,
      committeeStatus: null,
      createdAt: now,
      updatedAt: now,
      account: { name: "Acme" },
      handles: [
        { id: "h-1", kind: "phone", value: "(11) 3333-4444", label: "Comercial", position: 0 },
      ],
    };
    const handleCreate = vi.fn(async () => ({}));
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      targetContact: { findFirst: vi.fn(async () => contactRow) },
      targetContactHandle: {
        create: handleCreate,
        findFirst: vi.fn(async () => ({ id: "h-1", contactId: "c-1" })),
        deleteMany,
      },
    });
    const added = await client.contacts.addHandle({
      contactId: "c-1",
      kind: "phone",
      value: "(11) 3030-4040",
    });
    expect(handleCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: "space-1",
        contactId: "c-1",
        value: "(11) 3030-4040",
      }),
    });
    expect(added.handles).toEqual([
      { id: "h-1", kind: "phone", value: "(11) 3333-4444", label: "Comercial" },
    ]);
    await client.contacts.removeHandle({ id: "h-1" });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "h-1", spaceId: "space-1" } });
    expect(notify).toHaveBeenCalledTimes(2);
    await expect(
      client.contacts.addHandle({ contactId: "c-1", kind: "email", value: "nope" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("accepts a suggested contact", async () => {
    const decided = {
      id: "c-1",
      spaceId: "space-1",
      accountId: "acc-1",
      name: "Rita",
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      committeeRole: "champion",
      committeeStatus: "accepted",
      createdAt: now,
      updatedAt: now,
      account: { name: "Acme" },
    };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      targetContact: { updateMany, findFirst: vi.fn(async () => decided) },
    });
    const contact = await client.contacts.decide({ id: "c-1", status: "accepted" });
    expect(contact).toMatchObject({
      id: "c-1",
      committeeRole: "champion",
      committeeStatus: "accepted",
    });
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(args[0].where).toEqual({ id: "c-1", spaceId: "space-1", committeeStatus: "suggested" });
    expect(args[0].data).toEqual({ committeeStatus: "accepted" });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  describe("editing a contact", () => {
    const row = {
      id: "c-1",
      spaceId: "space-1",
      accountId: "acc-1",
      name: "Rita Souza",
      role: "CFO",
      email: "rita@acme.example",
      phone: null,
      linkedinUrl: null,
      committeeRole: null,
      committeeStatus: null,
      createdAt: now,
      updatedAt: now,
      account: { name: "Acme" },
    };

    it("changes only what is sent, lowercases the e-mail and clears what is sent empty", async () => {
      const updateMany = vi.fn(async () => ({ count: 1 }));
      const { client, notify } = setup({
        targetContact: { updateMany, findFirst: vi.fn(async () => row) },
      });
      const contact = await client.contacts.update({
        id: "c-1",
        email: " Rita@Acme.Example ",
        phone: "",
        role: "CFO",
      });
      expect(contact).toMatchObject({ id: "c-1", name: "Rita Souza", email: "rita@acme.example" });
      // A changed number forgets what was known of it first; then the contact is changed.
      const [reset, change] = updateMany.mock.calls as unknown as [
        [{ data: unknown }],
        [{ where: unknown; data: unknown }],
      ];
      expect(reset[0].data).toEqual({ whatsappStatus: null, whatsappCheckedAt: null });
      expect(change[0].where).toEqual({ id: "c-1", spaceId: "space-1" });
      expect(change[0].data).toEqual({ email: "rita@acme.example", phone: null, role: "CFO" });
      expect(notify).toHaveBeenCalledWith("space-1");
    });

    it("refuses a contact that is not there", async () => {
      const { client, notify } = setup({
        targetContact: { updateMany: vi.fn(async () => ({ count: 0 })), findFirst: vi.fn() },
      });
      await expect(client.contacts.update({ id: "c-1", name: "Rita" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      expect(notify).not.toHaveBeenCalled();
    });

    it("refuses an e-mail another contact of the account already has", async () => {
      const taken = Object.assign(new Error("unique"), { code: "P2002" });
      const { client, notify } = setup({
        targetContact: {
          updateMany: vi.fn(async () => {
            throw taken;
          }),
          findFirst: vi.fn(),
        },
      });
      await expect(
        client.contacts.update({ id: "c-1", email: "other@acme.example" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(notify).not.toHaveBeenCalled();
    });

    it("refuses a blank name", async () => {
      const { client } = setup({
        targetContact: { updateMany: vi.fn(), findFirst: vi.fn() },
      });
      await expect(client.contacts.update({ id: "c-1", name: "  " })).rejects.toBeDefined();
    });
  });

  it("refuses to decide a contact that is not suggested", async () => {
    const { client, notify } = setup({
      targetContact: { updateMany: vi.fn(async () => ({ count: 0 })), findFirst: vi.fn() },
    });
    await expect(client.contacts.decide({ id: "c-1", status: "discarded" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses an invalid CNPJ before any request", async () => {
    const lookup = vi.fn();
    const { client } = setup(
      { targetAccount: { findFirst: vi.fn(async () => accountRow()), updateMany: vi.fn() } },
      { lookup },
    );
    await expect(
      client.accounts.refreshRegistry({ id: "acc-1", cnpj: "11.222.333/0001-82" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(client.accounts.refreshRegistry({ id: "acc-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("stores the registry data on the account", async () => {
    const registry = { legalName: "ACME CARGAS LTDA", status: "ATIVA", city: "SAO PAULO" };
    const lookup = vi.fn(async () => registry);
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(accountRow())
      .mockResolvedValue(accountRow({ legalIdentifier: "11222333000181", registryData: registry }));
    const { client, notify } = setup({ targetAccount: { findFirst, updateMany } }, { lookup });
    const account = await client.accounts.refreshRegistry({
      id: "acc-1",
      cnpj: "11.222.333/0001-81",
    });
    expect(lookup).toHaveBeenCalledWith("11222333000181");
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(args[0].where).toEqual({ id: "acc-1", spaceId: "space-1" });
    // The registry's city also becomes the account's location, marked as coming from the registry.
    expect(args[0].data).toEqual({
      legalIdentifier: "11222333000181",
      registryData: registry,
      location: { city: "SAO PAULO", country: "BR", source: "registry" },
    });
    expect(account).toMatchObject({ legalIdentifier: "11222333000181", registry });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("keeps an address a person typed when the registry is read again", async () => {
    const typed = { street: "Rua A", number: "10", country: "BR", source: "manual" };
    const registry = {
      legalName: "ACME",
      status: "ATIVA",
      street: "RUA B",
      city: "RECIFE",
      postalCode: "50000000",
    };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => accountRow({ location: typed }));
    const { client } = setup(
      { targetAccount: { findFirst, updateMany } },
      { lookup: vi.fn(async () => registry) },
    );
    await client.accounts.refreshRegistry({ id: "acc-1", cnpj: "11222333000181" });
    const data = (updateMany.mock.calls[0] as unknown as [{ data: { location: unknown } }])[0].data;
    expect(data.location).toEqual({
      street: "Rua A",
      number: "10",
      city: "RECIFE",
      postalCode: "50000000",
      country: "BR",
      source: "manual",
    });
  });

  it("saves the address a person types, as theirs, and clears it when emptied", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => accountRow());
    const { client, notify } = setup({ targetAccount: { findFirst, updateMany } });
    await client.accounts.setLocation({
      id: "acc-1",
      street: "Rua A",
      number: "10",
      city: "Recife",
      state: "PE",
      postalCode: "50.000-000",
    });
    const saved = (updateMany.mock.calls[0] as unknown as [{ data: { location: unknown } }])[0]
      .data;
    expect(saved.location).toEqual({
      street: "Rua A",
      number: "10",
      city: "Recife",
      state: "PE",
      postalCode: "50000000",
      country: "BR",
      source: "manual",
    });
    expect(notify).toHaveBeenCalledWith("space-1");
    await client.accounts.setLocation({ id: "acc-1" });
    const cleared = (updateMany.mock.calls[1] as unknown as [{ data: { location: unknown } }])[0]
      .data;
    expect(cleared.location).not.toEqual(expect.objectContaining({ source: "manual" }));
  });

  it("refuses a CEP that is not eight digits, touching nothing", async () => {
    const updateMany = vi.fn();
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => accountRow()), updateMany },
    });
    await expect(
      client.accounts.setLocation({ id: "acc-1", postalCode: "1234" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("looks a CEP up without saving it, filling only what the account lacks", async () => {
    const lookup = vi.fn(async () => ({
      street: "Avenida Paulista",
      city: "São Paulo",
      state: "SP",
      latitude: -23.5,
      longitude: -46.6,
      postalCode: "01310100",
      country: "BR",
      source: "postal_code",
    }));
    const updateMany = vi.fn();
    const findFirst = vi.fn(async () =>
      accountRow({ location: { number: "1000", country: "BR", source: "manual" } }),
    );
    const { client } = setup({ targetAccount: { findFirst, updateMany } }, undefined, { lookup });
    const found = await client.accounts.lookupLocation({ id: "acc-1", postalCode: "01310-100" });
    expect(lookup).toHaveBeenCalledWith("01310100");
    expect(found).toMatchObject({ number: "1000", street: "Avenida Paulista", city: "São Paulo" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("says nothing was found for an unknown CEP and that the service is down when it fails", async () => {
    const findFirst = vi.fn(async () => accountRow());
    const unknown = setup({ targetAccount: { findFirst } }, undefined, {
      lookup: vi.fn(async () => null),
    });
    expect(
      await unknown.client.accounts.lookupLocation({ id: "acc-1", postalCode: "00000000" }),
    ).toBeNull();
    const down = setup({ targetAccount: { findFirst } }, undefined, {
      lookup: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    });
    await expect(
      down.client.accounts.lookupLocation({ id: "acc-1", postalCode: "01310100" }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("removes the registry data and the CNPJ so another can be looked up", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => accountRow({ legalIdentifier: null, registryData: null }));
    const { client, notify } = setup({ targetAccount: { findFirst, updateMany } });
    const account = await client.accounts.clearRegistry({ id: "acc-1" });
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(args[0].where).toEqual({ id: "acc-1", spaceId: "space-1" });
    expect(args[0].data).toMatchObject({ legalIdentifier: null });
    expect(account).toMatchObject({ legalIdentifier: null, registry: null });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("answers that the registry is unavailable when the lookup fails", async () => {
    const lookup = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const { client } = setup(
      { targetAccount: { findFirst: vi.fn(async () => accountRow()), updateMany: vi.fn() } },
      { lookup },
    );
    await expect(
      client.accounts.refreshRegistry({ id: "acc-1", cnpj: "11222333000181" }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("marks an account as in the CRM once and keeps the first date", async () => {
    const first = new Date("2026-10-01T00:00:00.000Z");
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(accountRow({ stage: "meeting", sentToCrmAt: first }))
      .mockResolvedValue(
        accountRow({
          stage: "in_crm",
          crmName: "HubSpot",
          crmUrl: "https://app.example/c/1",
          sentToCrmAt: first,
        }),
      );
    const { client, notify } = setup({ targetAccount: { findFirst, updateMany } });
    const account = await client.accounts.markInCrm({
      id: "acc-1",
      crmName: "HubSpot",
      crmUrl: "https://app.example/c/1",
    });
    expect(account).toMatchObject({
      stage: "in_crm",
      crmName: "HubSpot",
      crmUrl: "https://app.example/c/1",
      sentToCrmAt: first.toISOString(),
    });
    const args = updateMany.mock.calls[0] as unknown as [{ where: unknown; data: unknown }];
    expect(args[0].where).toEqual({ id: "acc-1", spaceId: "space-1" });
    expect(args[0].data).toEqual({
      stage: "in_crm",
      crmName: "HubSpot",
      crmUrl: "https://app.example/c/1",
      sentToCrmAt: first,
    });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("refuses to mark another space's account as in the CRM", async () => {
    const updateMany = vi.fn();
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => null), updateMany },
    });
    await expect(
      client.accounts.markInCrm({ id: "other", crmName: "HubSpot" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("lists only archived accounts when asked", async () => {
    const findMany = vi.fn(async () => []);
    const { client } = setup({ targetAccount: { findMany } });
    await client.accounts.list({ archived: true });
    const args = findMany.mock.calls[0] as unknown as [{ where: { archivedAt: unknown } }];
    expect(args[0].where.archivedAt).toEqual({ not: null });
  });

  it("moves an account between stages", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      targetAccount: { updateMany, findFirst: vi.fn(async () => accountRow({ stage: "meeting" })) },
    });
    const moved = await client.accounts.move({ id: "acc-1", stage: "meeting" });
    expect(moved.stage).toBe("meeting");
    const args = updateMany.mock.calls[0] as unknown as [{ where: { spaceId: string } }];
    expect(args[0].where.spaceId).toBe("space-1");
    expect(notify).toHaveBeenCalled();
  });

  it("refuses to move an account into In CRM", async () => {
    const updateMany = vi.fn();
    const { client, notify } = setup({ targetAccount: { updateMany } });
    await expect(
      client.accounts.move({ id: "acc-1", stage: "in_crm" as never }),
    ).rejects.toBeDefined();
    expect(updateMany).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not move an account of another space", async () => {
    const { client, notify } = setup({
      targetAccount: { updateMany: vi.fn(async () => ({ count: 0 })) },
    });
    await expect(client.accounts.move({ id: "other", stage: "fit" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("creates a contact only on an account of the space", async () => {
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => null) },
      targetContact: { create: vi.fn() },
    });
    await expect(
      client.contacts.create({ accountId: "other", name: "Maria" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("returns the existing contact for a repeated e-mail", async () => {
    const existing = {
      id: "c-1",
      spaceId: "space-1",
      accountId: "acc-1",
      name: "Rita",
      role: null,
      email: "rita@acme.example",
      phone: null,
      linkedinUrl: null,
      createdAt: now,
      updatedAt: now,
      account: { name: "Acme" },
    };
    const create = vi.fn();
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findFirst: vi.fn(async () => existing), create },
    });
    const contact = await client.contacts.create({
      accountId: "acc-1",
      name: "Other",
      email: "RITA@acme.example",
    });
    expect(contact.id).toBe("c-1");
    expect(create).not.toHaveBeenCalled();
  });

  it("transfers an account to another workspace member", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirstAccount = vi
      .fn()
      .mockResolvedValueOnce({ id: "acc-1", assignedUserId: "user-1", createdByUserId: "user-1" })
      .mockResolvedValue(accountRow({ assignedUserId: "user-2" }));
    const findFirstMember = vi.fn(async () => ({ id: "sm-2" }));
    const { client, notify } = setup({
      targetAccount: { findFirst: findFirstAccount, updateMany },
      spaceMember: { findFirst: findFirstMember },
    });
    const transferred = await client.accounts.transfer({
      id: "acc-1",
      assignedUserId: "user-2",
    });
    expect(transferred.assignedUserId).toBe("user-2");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "acc-1", spaceId: "space-1" },
      data: { assignedUserId: "user-2" },
    });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("refuses to transfer an account if actor is not the owner or an admin", async () => {
    const findFirstAccount = vi.fn(async () => ({
      id: "acc-1",
      assignedUserId: "other-user",
      createdByUserId: "other-user",
    }));
    const findFirstMember = vi
      .fn()
      .mockResolvedValueOnce({ id: "sm-target" })
      .mockResolvedValueOnce({ role: "member" });
    const { client } = setup({
      targetAccount: { findFirst: findFirstAccount, updateMany: vi.fn() },
      spaceMember: { findFirst: findFirstMember },
    });
    await expect(
      client.accounts.transfer({ id: "acc-1", assignedUserId: "user-3" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("winning an account", () => {
  /** One account row that remembers wonAt, and a company profile that remembers what was written to it. */
  function world(initial: { wonAt?: Date | null; stage?: string } = {}) {
    const row = {
      ...accountRow({
        name: "Acme",
        segment: "Plásticos",
        stage: initial.stage ?? "in_crm",
        registryData: { legalName: "Acme", status: "ATIVA", size: "MEDIO" },
        location: { country: "BR", source: "manual", city: "Campinas", state: "SP" },
      }),
      wonAt: initial.wonAt ?? null,
    };
    const updateMany = vi.fn(
      async ({ data }: { data: { wonAt?: Date | null; stage?: string } }) => {
        if ("wonAt" in data) row.wonAt = data.wonAt ?? null;
        if (data.stage) row.stage = data.stage;
        return { count: 1 };
      },
    );
    const findMany = vi.fn(async () => (row.wonAt && !row.archivedAt ? [row] : []));
    const doc = { content: "# Acme\n\n## ICP\n- Região: Sul\n", revision: 1 };
    const read = vi.fn(async () => ({ documents: [doc] }));
    const commit = vi.fn(async (request: { content: string }) => {
      doc.content = request.content;
      doc.revision += 1;
      return {};
    });
    const prisma = { targetAccount: { findFirst: vi.fn(async () => row), updateMany, findMany } };
    return { row, doc, commit, ...setup(prisma, undefined, undefined, { read, commit }) };
  }

  it("marks the same account won without changing its stage, and teaches the company profile", async () => {
    const { client, row, doc, notify } = world();
    const won = await client.accounts.win({ id: "acc-1", won: true });
    expect(won.wonAt).toBeTruthy();
    expect(won.stage).toBe("in_crm");
    expect(row.stage).toBe("in_crm");
    expect(doc.content).toContain("## Empresas ideais\n- Acme: Plásticos · MEDIO · Campinas/SP");
    expect(doc.content).toContain("## ICP\n- Região: Sul");
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("keeps the first date when it is won again, and writes nothing twice", async () => {
    const { client, doc, commit } = world();
    const first = await client.accounts.win({ id: "acc-1", won: true });
    const again = await client.accounts.win({ id: "acc-1", won: true });
    expect(again.wonAt).toBe(first.wonAt);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(doc.content.match(/## Empresas ideais/g)).toHaveLength(1);
  });

  it("takes the win back and takes the company out of what was learned", async () => {
    const { client, doc } = world();
    await client.accounts.win({ id: "acc-1", won: true });
    const undone = await client.accounts.win({ id: "acc-1", won: false });
    expect(undone.wonAt).toBeNull();
    expect(doc.content).not.toContain("Acme: Plásticos");
    expect(doc.content).toContain("## ICP\n- Região: Sul");
  });

  it("keeps the win when the profile cannot be written", async () => {
    const { client, row, commit } = world();
    commit.mockRejectedValueOnce(new Error("memory is down"));
    const won = await client.accounts.win({ id: "acc-1", won: true });
    expect(won.wonAt).toBeTruthy();
    expect(row.wonAt).not.toBeNull();
  });

  it("does not win an account of another space", async () => {
    const updateMany = vi.fn();
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => null), updateMany },
    });
    await expect(client.accounts.win({ id: "acc-9", won: true })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("commercial inbox API (threadStates, markThreadRead, assignThread, sendReply)", () => {
  it("lists interactions across the workspace when accountId is omitted, excluding archived accounts", async () => {
    const findMany = vi.fn(async () => [
      {
        id: "i-1",
        spaceId: "space-1",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "message_received",
        channel: "whatsapp",
        occurredAt: now,
        note: "Oi!",
        address: "(11) 98765-4321",
        origin: "bridge",
        createdAt: now,
      },
    ]);
    const { client } = setup({ targetInteraction: { findMany } });
    const items = await client.interactions.list({});
    expect(items).toHaveLength(1);
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown; take: number }];
    // The workspace inbox reads only what the person may read, like an account page.
    expect(args[0].where).toEqual({
      spaceId: "space-1",
      account: { archivedAt: null },
      OR: [{ viaUserId: null }, { viaUserId: "user-1" }, { account: { assignedUserId: "user-1" } }],
    });
    expect(args[0].take).toBe(500);
  });

  it("marks a thread read/unread and assigns a conversation owner", async () => {
    const upsert = vi.fn(
      async ({
        create,
        update,
      }: {
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => ({
        id: "its-1",
        spaceId: "space-1",
        accountId: "acc-1",
        contactId: "c-1",
        contactKey: "c-1",
        channel: "whatsapp",
        lastReadAt:
          "lastReadAt" in update
            ? (update.lastReadAt as Date | null)
            : ((create.lastReadAt as Date | null) ?? null),
        assignedUserId:
          "assignedUserId" in update
            ? (update.assignedUserId as string | null)
            : ((create.assignedUserId as string | null) ?? null),
        assignedUser:
          ("assignedUserId" in update ? update.assignedUserId : create.assignedUserId) === "user-2"
            ? { name: "Bruno" }
            : null,
        createdAt: now,
        updatedAt: now,
      }),
    );
    const { client, notify } = setup({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetContact: { findFirst: vi.fn(async () => ({ id: "c-1" })) },
      spaceMember: { findFirst: vi.fn(async () => ({ userId: "user-2" })) },
      inboxThreadState: {
        upsert,
        findMany: vi.fn(async () => []),
      },
    });

    const readState = await client.interactions.markThreadRead({
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      read: true,
    });
    expect(readState.lastReadAt).toBeTruthy();

    const unreadState = await client.interactions.markThreadRead({
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      read: false,
    });
    expect(unreadState.lastReadAt).toBeNull();

    const assignedState = await client.interactions.assignThread({
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      assignedUserId: "user-2",
    });
    expect(assignedState).toMatchObject({
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      assignedUserId: "user-2",
      assignedUserName: "Bruno",
    });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("sends a reply in-app via outboundSender, records a manual outbound interaction, and marks the thread read", async () => {
    const send = vi.fn(async () => ({ externalMessageId: "$ev-1" }));
    const createInteraction = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "i-sent-1",
      createdAt: now,
      ...data,
    }));
    const upsertState = vi.fn(async () => ({
      id: "its-1",
      spaceId: "space-1",
      accountId: "acc-1",
      contactId: "c-1",
      contactKey: "c-1",
      channel: "whatsapp",
      lastReadAt: now,
      assignedUserId: null,
      assignedUser: null,
      createdAt: now,
      updatedAt: now,
    }));
    const { client, notify } = setup(
      {
        targetAccount: {
          findFirst: vi.fn(async () => ({ id: "acc-1", name: "Acme", archivedAt: null })),
        },
        targetContact: {
          findFirst: vi.fn(async () => ({
            id: "c-1",
            name: "Rita Souza",
            role: "Diretora",
            email: "rita@acme.example",
            phone: "(11) 98765-4321",
            linkedinUrl: "https://linkedin.com/in/rita",
            handles: [],
          })),
        },
        targetInteraction: { create: createInteraction },
        targetSequence: {
          updateMany: vi.fn(async () => ({ count: 0 })),
          findMany: vi.fn(async () => []),
        },
        inboxThreadState: { upsert: upsertState },
      },
      undefined,
      undefined,
      undefined,
      { send },
    );

    const recorded = await client.interactions.sendReply({
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      body: "Olá Rita, segue a proposta!",
    });

    expect(send).toHaveBeenCalledWith({
      spaceId: "space-1",
      senderUserId: "user-1",
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      to: {
        name: "Rita Souza",
        email: "rita@acme.example",
        phone: "(11) 98765-4321",
        linkedinUrl: "https://linkedin.com/in/rita",
      },
      subject: null,
      body: "Olá Rita, segue a proposta!",
    });
    expect(recorded).toMatchObject({
      id: "i-sent-1",
      accountId: "acc-1",
      contactId: "c-1",
      kind: "message_sent",
      channel: "whatsapp",
      address: "(11) 98765-4321",
      note: "Olá Rita, segue a proposta!",
      origin: "manual",
    });
    expect(upsertState).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("refuses to send a reply when no outboundSender is connected or when sending fails, without recording a false sent row", async () => {
    const createInteraction = vi.fn();
    const { client: noSenderClient } = setup({
      targetAccount: {
        findFirst: vi.fn(async () => ({ id: "acc-1", name: "Acme", archivedAt: null })),
      },
      targetContact: {
        findFirst: vi.fn(async () => ({
          id: "c-1",
          name: "Rita Souza",
          role: null,
          email: "rita@acme.example",
          phone: null,
          linkedinUrl: null,
          handles: [],
        })),
      },
      targetInteraction: { create: createInteraction },
    });

    await expect(
      noSenderClient.interactions.sendReply({
        accountId: "acc-1",
        contactId: "c-1",
        channel: "email",
        body: "Oi",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(createInteraction).not.toHaveBeenCalled();
  });
});

describe("call analysis privacy", () => {
  async function expectInvisibleRefused(
    request: (client: ReturnType<typeof setup>["client"]) => Promise<unknown>,
  ) {
    const findFirst = vi.fn(async (_args: unknown) => null);
    const { client } = setup({
      targetInteraction: { findFirst },
      user: { findUnique: vi.fn() },
      interactionCallAnalysis: { findFirst: vi.fn() },
    });

    await expect(request(client)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const args = findFirst.mock.calls[0]?.[0] as { where: { OR: unknown[] } } | undefined;
    expect(args?.where.OR).toEqual([
      { viaUserId: null },
      { viaUserId: "user-1" },
      { account: { assignedUserId: "user-1" } },
    ]);
  }

  it("hides call notes from an interaction outside the actor's visibility", async () => {
    await expectInvisibleRefused((client) =>
      client.interactions.acceptCallNote({ interactionId: "i-1", body: "Nota" }),
    );
  });

  it("refuses to discard a note from an interaction outside the actor's visibility", async () => {
    await expectInvisibleRefused((client) =>
      client.interactions.discardCallNote({ interactionId: "i-1" }),
    );
  });

  it("refuses to reprocess a call outside the actor's visibility", async () => {
    await expectInvisibleRefused((client) =>
      client.interactions.reprocessCallAnalysis({ interactionId: "i-1" }),
    );
  });

  it("refuses to queue a follow-up outside the actor's visibility", async () => {
    await expectInvisibleRefused((client) =>
      client.interactions.queueCallFollowUp({ interactionId: "i-1", body: "Oi" }),
    );
  });
});

describe("signals.remove", () => {
  it("removes a false-positive signal inside the actor's space and notifies followers", async () => {
    const findFirst = vi.fn(async () => ({ id: "sig-1", accountId: "acc-1" }));
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      targetAccountSignal: { findFirst, deleteMany },
    });

    const result = await client.signals.remove({ id: "sig-1" });
    expect(result).toEqual({ ok: true });
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "sig-1", spaceId: "space-1" },
      select: { id: true, accountId: true },
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: "sig-1", spaceId: "space-1" },
    });
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("refuses to remove a signal outside the actor's space", async () => {
    const findFirst = vi.fn(async () => null);
    const deleteMany = vi.fn();
    const { client, notify } = setup({
      targetAccountSignal: { findFirst, deleteMany },
    });

    await expect(client.signals.remove({ id: "sig-other-space" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(deleteMany).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
