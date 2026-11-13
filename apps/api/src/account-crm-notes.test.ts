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
const at = new Date("2026-11-01T10:00:00.000Z");

function setup(prisma: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const notify = vi.fn(async () => {});
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify, follow: vi.fn() },
      ...extra,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, notify };
}

const note = (overrides: Record<string, unknown> = {}) => ({
  id: "n-1",
  spaceId: "space-1",
  accountId: "acc-1",
  body: "Falou com a diretoria",
  source: "manual",
  provider: null,
  externalId: null,
  authorUserId: "user-1",
  authorName: "Ana",
  occurredAt: at,
  createdAt: at,
  updatedAt: at,
  ...overrides,
});

const notAnOwner = { findFirst: vi.fn(async () => null) };

describe("notes API", () => {
  it("lists the notes of an account of the space, newest first, saying which the reader may change", async () => {
    const findMany = vi.fn(async () => [
      note({ id: "n-2", source: "crm", provider: "hubspot", authorUserId: null }),
      note(),
    ]);
    const { client } = setup({ accountNote: { findMany }, spaceMember: notAnOwner });
    const notes = await client.notes.list({ accountId: "acc-1" });
    expect(notes.map((entry) => [entry.id, entry.source, entry.editable])).toEqual([
      ["n-2", "crm", false],
      ["n-1", "manual", true],
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "space-1", accountId: "acc-1" } }),
    );
  });

  it("keeps a new note with the author's name", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...note(),
      ...data,
    }));
    const { client } = setup({
      accountNote: { create },
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      user: { findUnique: vi.fn(async () => ({ name: "Ana" })) },
      spaceMember: notAnOwner,
    });
    const made = await client.notes.create({ accountId: "acc-1", body: "  Retornar sexta  " });
    expect(made).toMatchObject({ body: "Retornar sexta", authorName: "Ana", editable: true });
  });

  it("refuses an empty note and one on an account of another workspace", async () => {
    const { client } = setup({
      targetAccount: { findFirst: vi.fn(async () => null) },
      user: { findUnique: vi.fn(async () => ({ name: "Ana" })) },
      spaceMember: notAnOwner,
    });
    await expect(client.notes.create({ accountId: "acc-1", body: "   " })).rejects.toThrow();
    await expect(client.notes.create({ accountId: "acc-9", body: "Oi" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("does not let someone else change or remove a note, nor anyone change one the CRM holds", async () => {
    const update = vi.fn();
    const remove = vi.fn();
    const others = note({ authorUserId: "user-2" });
    const { client } = setup({
      accountNote: { findFirst: vi.fn(async () => others), update, delete: remove },
      spaceMember: notAnOwner,
    });
    await expect(client.notes.update({ id: "n-1", body: "x" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(client.notes.delete({ id: "n-1" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    const fromCrm = setup({
      accountNote: {
        findFirst: vi.fn(async () => note({ source: "crm", provider: "hubspot" })),
        update,
        delete: remove,
      },
      spaceMember: notAnOwner,
    });
    await expect(fromCrm.client.notes.delete({ id: "n-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("lets the author remove their own note", async () => {
    const remove = vi.fn(async () => note());
    const { client } = setup({
      accountNote: { findFirst: vi.fn(async () => note()), delete: remove },
      spaceMember: notAnOwner,
    });
    expect(await client.notes.delete({ id: "n-1" })).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith({ where: { id: "n-1" } });
  });
});

describe("the account's site, over the API", () => {
  const row = {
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
    createdAt: at,
    updatedAt: at,
    contacts: [],
    signals: [],
    interactions: [],
  };

  it("removes it, and refuses one that is no site or that another account has", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async (args: { where: { NOT?: unknown; domain?: string } }) =>
      args.where.NOT ? (args.where.domain === "taken.example" ? { name: "Other Co" } : null) : row,
    );
    const { client } = setup({ targetAccount: { findFirst, updateMany } });
    await client.accounts.update({ id: "acc-1", domain: null });
    expect(updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ domain: null }) }),
    );
    await expect(
      client.accounts.update({ id: "acc-1", domain: "not a site" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      client.accounts.update({ id: "acc-1", domain: "taken.example" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("a bridged message changing side, over the API", () => {
  const message = (overrides: Record<string, unknown> = {}) => ({
    id: "i-1",
    spaceId: "space-1",
    accountId: "acc-1",
    contactId: "c-1",
    kind: "message_received",
    channel: "whatsapp",
    occurredAt: at,
    note: "Oi",
    address: null,
    origin: "bridge",
    createdByBotId: null,
    createdByUserId: null,
    createdAt: at,
    ...overrides,
  });

  it("moves it to the other side and tells the followers", async () => {
    const update = vi.fn(async ({ data }: { data: { kind: string } }) => message(data));
    const { client, notify } = setup({
      targetInteraction: { findFirst: vi.fn(async () => message()), update },
    });
    expect((await client.interactions.flip({ id: "i-1" })).kind).toBe("message_sent");
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("refuses what someone wrote down", async () => {
    const update = vi.fn();
    const { client } = setup({
      targetInteraction: {
        findFirst: vi.fn(async () => message({ origin: "manual" })),
        update,
      },
    });
    await expect(client.interactions.flip({ id: "i-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("the CRM over the API", () => {
  const connection = {
    id: "conn-1",
    provider: "hubspot",
    displayName: "HubSpot",
    providerRef: null,
    userId: "user-1",
  };
  const hubspot = (results: unknown[]) => ({
    resolve: vi.fn(async () => ({
      async *execute() {
        yield { type: "result", data: { results } };
      },
    })),
  });

  it("asks the connected CRM and ties the account to the company with its site", async () => {
    const link = vi.fn();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      connection: { findMany: vi.fn(async () => [connection]) },
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme",
          domain: "acme.example",
          legalIdentifier: null,
          stage: "hot",
          crmName: null,
          crmUrl: null,
          sentToCrmAt: null,
        })),
        updateMany,
      },
      accountCrmLink: {
        findFirst: vi
          .fn<() => Promise<unknown>>()
          // No tie yet, none of another account, then the new one for the answer.
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValue({
            provider: "hubspot",
            matchedBy: "domain",
            status: "active",
            externalUrl: null,
            lastSeenAt: at,
          }),
        findUnique: vi.fn(async () => null),
        upsert: vi.fn(async (args: unknown) => {
          link(args);
          return { id: "l-1", accountId: "acc-1", provider: "hubspot", externalId: "501" };
        }),
        update: vi.fn(),
      },
      accountNote: { upsert: vi.fn(), deleteMany: vi.fn() },
    };
    const { client } = setup(prisma, {
      integrationSettings: hubspot([
        { id: "501", properties: { name: "Acme", domain: "acme.example" } },
      ]),
    });
    const result = await client.crm.check({ accountId: "acc-1" });
    expect(result.status).toBe("linked");
    expect(result.link).toMatchObject({
      provider: "hubspot",
      label: "HubSpot",
      matchedBy: "domain",
    });
    expect(link).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ externalId: "501", stageBeforeCrm: "hot" }),
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ stage: "in_crm" }) }),
    );
  });

  it("says no CRM is connected when none is, without touching the account", async () => {
    const updateMany = vi.fn();
    const { client } = setup(
      {
        connection: { findMany: vi.fn(async () => []) },
        targetAccount: {
          findFirst: vi.fn(async () => ({
            id: "acc-1",
            name: "Acme",
            domain: null,
            legalIdentifier: null,
          })),
          updateMany,
        },
        accountCrmLink: { findFirst: vi.fn(async () => null) },
      },
      { integrationSettings: hubspot([]) },
    );
    expect((await client.crm.check({ accountId: "acc-1" })).status).toBe("no_crm");
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("will not read a CRM the person has not connected", async () => {
    const { client } = setup(
      { connection: { findFirst: vi.fn(async () => null) } },
      { integrationSettings: hubspot([]) },
    );
    await expect(client.crm.import({ connectionId: "conn-9", dryRun: true })).rejects.toMatchObject(
      { code: "BAD_REQUEST" },
    );
  });

  it("counts a CRM's companies on a dry run and writes nothing", async () => {
    const create = vi.fn();
    const { client, notify } = setup(
      {
        connection: { findFirst: vi.fn(async () => connection) },
        accountCrmLink: { findMany: vi.fn(async () => []) },
        targetAccount: { findMany: vi.fn(async () => []), create },
      },
      {
        integrationSettings: hubspot([
          { id: "1", properties: { name: "Alfa Cargas", domain: "alfa.example" } },
          { id: "2", properties: { name: "Beta Trading" } },
        ]),
      },
    );
    expect(await client.crm.import({ connectionId: "conn-1", dryRun: true })).toEqual({
      scanned: 2,
      created: 2,
      existing: 0,
      possible: 0,
      failed: 0,
      next: null,
    });
    expect(create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
