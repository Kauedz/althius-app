import { DATA_PROVIDERS } from "@althius/contracts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  listAccountRows: vi.fn(),
  getAccountDetailRow: vi.fn(),
  listAccountNotes: vi.fn(),
  listContactRows: vi.fn(),
  listRoundRows: vi.fn(),
  getPlatformCredits: vi.fn(),
}));

vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/db")>()),
  ...db,
}));

import {
  ASSISTANT_TOOL_NAMES,
  createAssistantServer,
  serveAssistantRequest,
} from "./assistant-server.js";

const NOW = new Date("2026-11-01T12:00:00.000Z");
const actor = { userId: "user-1", spaceId: "space-1" };
const prisma = {
  space: { findUnique: vi.fn() },
  targetAccount: { findFirst: vi.fn() },
};

/** A row as the database returns it, with the internal and vendor-flavoured fields a careless mapper would pass on. */
function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "acc-1",
    spaceId: "space-1",
    name: "ABC Company",
    domain: "abc.example",
    segment: "logistics",
    fit: null,
    stage: "discovery",
    wonAt: null,
    createdByBotId: "bot-1",
    createdByUserId: "user-1",
    assignedUserId: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    legalIdentifier: "12345678000190",
    registryData: { legalName: "ABC Ltda", status: "ATIVA", size: "MICRO EMPRESA" },
    location: { city: "Campinas", state: "SP", country: "BR", source: "registry" },
    crmName: null,
    crmUrl: null,
    sentToCrmAt: null,
    contacts: [],
    signals: [{ phrase: "Hiring", source: "kipflow", firedAt: NOW, typeId: "hiring" }],
    interactions: [],
    createdByBot: null,
    createdByUser: { name: "Ana" },
    assignedUser: null,
    ...overrides,
  };
}

async function connect(onCall = vi.fn()) {
  const server = createAssistantServer({
    prisma: prisma as never,
    actor,
    now: () => NOW,
    onCall,
  });
  const client = new Client({ name: "fake-assistant", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, onCall };
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
  return { isError: Boolean(result.isError), text };
}

beforeEach(() => {
  vi.resetAllMocks();
  db.listAccountRows.mockResolvedValue([accountRow()]);
  db.getAccountDetailRow.mockResolvedValue(accountRow());
  db.listAccountNotes.mockResolvedValue([
    {
      id: "n1",
      body: "Asked for a quote in March.",
      source: "manual",
      authorName: "Ana",
      occurredAt: NOW,
      provider: null,
    },
  ]);
  db.listContactRows.mockResolvedValue([
    {
      id: "c1",
      accountId: "acc-1",
      account: { name: "ABC Company" },
      name: "Bia Souza",
      role: "Head of Logistics",
      email: "bia@abc.example",
      phone: "1999990000",
      linkedinUrl: null,
      handles: [],
      photo: null,
      provenance: { email: { source: "kipflow", confidence: 0.9 } },
      committeeRole: "decision_maker",
      committeeStatus: "accepted",
      createdAt: NOW,
    },
  ]);
  db.listRoundRows.mockResolvedValue([]);
  db.getPlatformCredits.mockResolvedValue({
    balance: { total: 940, monthlyRemaining: 900, topup: 40 },
    monthlyAllowance: 1000,
    resetsAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  prisma.space.findUnique.mockResolvedValue({ organizationId: "org-1" });
  prisma.targetAccount.findFirst.mockResolvedValue({ id: "acc-1" });
});

describe("assistant server", () => {
  it("offers the four reading tools and every one says it only reads", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...ASSISTANT_TOOL_NAMES].sort());
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }
  });

  it("searches only the person's own space and hands over named fields", async () => {
    const { client, onCall } = await connect();
    const { text, isError } = await call(client, "search_accounts", { query: "abc" });
    expect(isError).toBe(false);
    expect(db.listAccountRows.mock.calls[0]?.[1]).toBe("space-1");
    const [account] = JSON.parse(text).accounts;
    expect(account).toMatchObject({ id: "acc-1", name: "ABC Company", stage: "discovery" });
    expect(Object.keys(account)).not.toContain("spaceId");
    expect(Object.keys(account)).not.toContain("createdByBotId");
    expect(onCall).toHaveBeenCalledWith({ tool: "search_accounts", ok: true });
  });

  it("answers what the team noted about a company, with its contacts", async () => {
    const { client } = await connect();
    const { text } = await call(client, "get_account", { accountId: "acc-1" });
    const account = JSON.parse(text);
    expect(account.notes).toEqual([
      { text: "Asked for a quote in March.", author: "Ana", at: NOW.toISOString(), from: "team" },
    ]);
    expect(account.contacts[0]).toMatchObject({
      name: "Bia Souza",
      committeeRole: "decision_maker",
    });
    expect(account.company).toMatchObject({ legalName: "ABC Ltda" });
    expect(db.getAccountDetailRow.mock.calls[0]?.[1]).toBe("space-1");
  });

  it("does not find an account that is archived or in another space", async () => {
    const { client } = await connect();
    db.getAccountDetailRow.mockResolvedValueOnce(accountRow({ archivedAt: NOW }));
    expect(await call(client, "get_account", { accountId: "acc-1" })).toEqual({
      isError: true,
      text: "Account not found.",
    });
    db.getAccountDetailRow.mockResolvedValueOnce(null);
    expect((await call(client, "get_account", { accountId: "elsewhere" })).isError).toBe(true);
  });

  it("answers with credits only, never what the services cost", async () => {
    const { client } = await connect();
    const { text } = await call(client, "get_credits");
    expect(JSON.parse(text)).toEqual({
      available: 940,
      monthlyAllowance: 1000,
      renewsAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("turns a failure into one fixed sentence and tells the audit it failed", async () => {
    const { client, onCall } = await connect();
    db.listAccountRows.mockRejectedValueOnce(new Error("kipflow key sk-123 rejected at db host"));
    const { isError, text } = await call(client, "search_accounts");
    expect(isError).toBe(true);
    expect(text).toBe("Something went wrong. Try again in a moment.");
    expect(onCall).toHaveBeenCalledWith({ tool: "search_accounts", ok: false });
  });

  it("never names a data service in anything it says", async () => {
    const { client } = await connect();
    const said = [
      await call(client, "search_accounts"),
      await call(client, "get_account", { accountId: "acc-1" }),
      await call(client, "list_saved_searches"),
      await call(client, "get_credits"),
    ]
      .map((answer) => answer.text.toLowerCase())
      .join("\n");
    for (const provider of DATA_PROVIDERS) expect(said).not.toContain(provider);
  });

  it("answers an HTTP request on its own, with no session to find again", async () => {
    const request = (body: unknown) =>
      new Request("https://app.example/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(body),
      });
    const response = await serveAssistantRequest(
      request({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_credits", arguments: {} },
      }),
      { prisma: prisma as never, actor, now: () => NOW },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(JSON.parse(body.result.content[0].text).available).toBe(940);
  });
});
