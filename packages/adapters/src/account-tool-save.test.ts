import { describe, expect, it, vi } from "vitest";
import { taskTools } from "./run-tools-tasks.js";

/**
 * What the bot says it saved must be saved. These go through the tool handlers themselves, with the arguments the
 * model sends, over a small in-memory table: every field the tool accepts has to reach the row.
 */

const NOW = new Date("2026-11-11T12:00:00Z");

function table(initial: Record<string, unknown> = {}) {
  let row: Record<string, unknown> | null = {
    id: "acc-1",
    spaceId: "ws",
    name: "Acme Cargas",
    domain: null,
    legalIdentifier: null,
    segment: null,
    fit: null,
    stage: "discovery",
    registryData: null,
    location: null,
    createdByBotId: "bot-1",
    createdByUserId: "user-1",
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    contacts: [],
    signals: [],
    interactions: [],
    ...initial,
  };
  const targetAccount = {
    findFirst: vi.fn(async ({ where }: { where?: { domain?: unknown; OR?: unknown } }) => {
      // Looking for a duplicate before a create finds nothing; looking for the account finds it.
      if (where && ("OR" in where || "domain" in where) && !("id" in where)) return null;
      return row;
    }),
    updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if (!row) return { count: 0 };
      row = { ...row, ...data };
      return { count: 1 };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      row = { ...(row ?? {}), id: "acc-new", ...data, contacts: [], signals: [], interactions: [] };
      return row;
    }),
  };
  return { prisma: { targetAccount }, row: () => row };
}

function context(prisma: unknown) {
  return {
    deps: { prisma, onAccountChange: vi.fn(async () => {}) },
    run: { spaceId: "ws", userId: "user-1" },
    bot: { id: "bot-1" },
  } as never;
}

const call = (args: Record<string, unknown>) =>
  ({ args, effectKey: "fx-1", finish: (value: unknown) => value }) as never;

const CNPJ = "11222333000181";

describe("account_update keeps every field it accepts", () => {
  it("saves site, CNPJ, size, city and state, and says what it saved", async () => {
    const { prisma, row } = table();
    const result = (await taskTools.account_update?.(
      context(prisma),
      call({
        id: "acc-1",
        domain: "https://www.acmecargas.com.br/",
        cnpj: "11.222.333/0001-81",
        size: "EPP",
        city: "Campinas",
        state: "sp",
      }),
    )) as { saved: Record<string, string | null> };
    expect(row()).toMatchObject({
      domain: "acmecargas.com.br",
      legalIdentifier: CNPJ,
      registryData: expect.objectContaining({ size: "EPP" }),
      location: expect.objectContaining({ city: "Campinas", state: "SP" }),
    });
    expect(result.saved).toEqual({
      domain: "acmecargas.com.br",
      cnpj: CNPJ,
      size: "EPP",
      city: "Campinas",
      state: "SP",
    });
  });

  it.each([
    ["site", { domain: "acme.com.br" }, { domain: "acme.com.br" }],
    ["porte", { size: "ME" }, { size: "ME" }],
    ["cidade e UF", { city: "Recife", state: "PE" }, { city: "Recife", state: "PE" }],
  ])("saves the %s on its own", async (_label, args, expected) => {
    const { prisma } = table();
    const result = (await taskTools.account_update?.(
      context(prisma),
      call({ id: "acc-1", ...args }),
    )) as { saved: Record<string, string | null> };
    expect(result.saved).toMatchObject(expected);
  });

  it("says nothing was saved, instead of claiming it, when the CNPJ belongs to another company", async () => {
    // The account is Acme Cargas of Campinas; the CNPJ the bot found is for a homonym in Recife.
    const { prisma, row } = table({
      domain: "acmecargas.com.br",
      location: { city: "Campinas", state: "SP", country: "BR" },
    });
    const result = (await taskTools.account_update?.(
      context(prisma),
      call({
        id: "acc-1",
        cnpj: CNPJ,
        domain: "acmecargas-recife.com.br",
        city: "Recife",
        state: "PE",
      }),
    )) as { error?: string; saved?: unknown };
    expect(result.error).toContain("still to be confirmed");
    expect(result.saved).toBeUndefined();
    expect(row()).toMatchObject({ legalIdentifier: null });
  });
});

describe("account_create keeps the CNPJ", () => {
  it("saves the CNPJ given at creation and says so", async () => {
    const { prisma, row } = table();
    const result = (await taskTools.account_create?.(
      context(prisma),
      call({ name: "Beta Transportes", domain: "beta.com.br", cnpj: CNPJ }),
    )) as { saved: Record<string, string | null> };
    expect(row()).toMatchObject({ legalIdentifier: CNPJ, domain: "beta.com.br" });
    expect(result.saved).toMatchObject({ cnpj: CNPJ, domain: "beta.com.br" });
  });
});

describe("discovery_search", () => {
  it("queues the search and answers immediately that it is running", async () => {
    const enqueue = vi.fn(async () => undefined);
    const ctx = {
      deps: { jobs: { enqueue }, discovery: { provider: {} } },
      run: { id: "run-1", spaceId: "ws" },
    } as never;
    const result = (await taskTools.discovery_search?.(
      ctx,
      call({ exactCount: 5, roles: ["BDR"] }),
    )) as { status: string; note: string; since: string };

    expect(result).toMatchObject({
      ok: true,
      status: "running",
      found: 0,
      target: 5,
      view: "/app/contas?tab=discovery",
    });
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "discovery.search",
        replaceKey: "discovery.search:run-1:fx-1",
        payload: expect.objectContaining({
          runId: "run-1",
          callId: "fx-1",
          since: result.since,
          args: { exactCount: 5, roles: ["BDR"] },
        }),
      }),
    );
  });
});
