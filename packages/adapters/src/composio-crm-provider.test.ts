import type { ConnectorCall, ConnectorEvent } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  CrmMissing,
  CrmUnavailable,
  createComposioCrmProvider,
  plainText,
  unwrapCrmData,
} from "./composio-crm-provider.js";

const connection = (provider: string) => ({
  id: "conn-1",
  provider,
  displayName: provider,
  providerRef: null,
});

/** Composio answering each tool with what the test says; `error` makes the call fail with that message. */
function composioWith(answers: Record<string, unknown | { error: string }>) {
  const execute = vi.fn(async function* (call: ConnectorCall): AsyncGenerator<ConnectorEvent> {
    const answer = answers[call.tool];
    if (answer && typeof answer === "object" && "error" in answer) {
      yield { type: "error", message: (answer as { error: string }).error };
      return;
    }
    yield { type: "result", data: answer };
  });
  return { execute };
}

const crmFor = (provider: string, answers: Record<string, unknown>) => {
  const composio = composioWith(answers);
  const crm = createComposioCrmProvider({
    composio,
    spaceId: "ws",
    userId: "u1",
    connection: connection(provider),
  });
  if (!crm) throw new Error("no provider");
  return { crm, execute: composio.execute };
};

const sentTo = (execute: ReturnType<typeof composioWith>["execute"], index = 0) =>
  (execute.mock.calls[index] as unknown as [ConnectorCall])[0];

describe("reading what Composio hands back", () => {
  it("reads an answer wrapped, as text, or as it is", () => {
    const body = { results: [{ id: "1" }] };
    expect(unwrapCrmData(body)).toEqual(body);
    expect(unwrapCrmData(JSON.stringify(body))).toEqual(body);
    expect(unwrapCrmData({ data: body, successful: true })).toEqual(body);
    expect(
      unwrapCrmData({ data: JSON.stringify({ response_data: body }), successful: true }),
    ).toEqual(body);
  });

  it("reads a note kept as HTML down to its words", () => {
    expect(plainText("<p>Ligar &amp; <b>confirmar</b></p><p>Pediu proposta</p>")).toBe(
      "Ligar & confirmar\nPediu proposta",
    );
  });
});

describe("HubSpot", () => {
  const company = {
    id: "501",
    properties: {
      name: "Acme Cargas",
      domain: "acme.example",
      industry: "LOGISTICS",
      lifecyclestage: "lead",
    },
  };

  it("finds companies by site, in the product's words", async () => {
    const { crm, execute } = crmFor("hubspot", {
      HUBSPOT_SEARCH_COMPANIES: { data: { results: [company] }, successful: true },
    });
    expect(await crm.find({ domain: "acme.example" })).toEqual([
      {
        externalId: "501",
        name: "Acme Cargas",
        website: "acme.example",
        cnpj: null,
        sector: "LOGISTICS",
        stage: "lead",
        url: null,
        ownerEmail: null,
      },
    ]);
    expect(sentTo(execute).args).toMatchObject({
      filterGroups: [
        { filters: [{ propertyName: "domain", operator: "EQ", value: "acme.example" }] },
      ],
    });
  });

  it("lists a page and says where the next one starts", async () => {
    const { crm, execute } = crmFor("hubspot", {
      HUBSPOT_LIST_COMPANIES: { results: [company], paging: { next: { after: "42" } } },
    });
    const page = await crm.list({ cursor: "10", limit: 100 });
    expect(page.items).toHaveLength(1);
    expect(page.next).toBe("42");
    expect(sentTo(execute).args).toMatchObject({ limit: 100, after: "10" });
  });

  it("reads the notes of a company, newest first, as plain text", async () => {
    const { crm, execute } = crmFor("hubspot", {
      HUBSPOT_SEARCH_CRM_OBJECTS_BY_CRITERIA: {
        results: [
          {
            id: "n1",
            properties: {
              hs_note_body: "<p>Reunião <b>boa</b></p>",
              hs_timestamp: "2026-10-01T10:00:00Z",
            },
          },
        ],
      },
    });
    const page = await crm.notes("501", { limit: 50 });
    expect(page.items).toEqual([
      {
        externalId: "n1",
        body: "Reunião boa",
        authorName: null,
        occurredAt: "2026-10-01T10:00:00Z",
      },
    ]);
    expect(sentTo(execute).args).toMatchObject({
      objectType: "notes",
      filterGroups: [{ filters: [{ propertyName: "associations.company", value: "501" }] }],
    });
  });

  it("reads a CNPJ the CRM keeps in a field named for it", async () => {
    const { crm } = crmFor("hubspot", {
      HUBSPOT_SEARCH_COMPANIES: {
        results: [{ id: "7", properties: { name: "Beta", cnpj_da_empresa: "11.222.333/0001-81" } }],
      },
    });
    expect((await crm.find({ name: "Beta" }))[0]?.cnpj).toBe("11.222.333/0001-81");
  });

  it("says a company is gone only when the CRM says it is not there", async () => {
    const missing = crmFor("hubspot", {
      HUBSPOT_GET_COMPANY: { error: "Company 501 not found (404)" },
    });
    expect(await missing.crm.get("501")).toBeNull();
    const down = crmFor("hubspot", {
      HUBSPOT_GET_COMPANY: { error: "Rate limit exceeded, try later" },
    });
    await expect(down.crm.get("501")).rejects.toBeInstanceOf(CrmUnavailable);
  });

  it("treats a failure while listing as an outage, never as an empty CRM", async () => {
    const { crm } = crmFor("hubspot", { HUBSPOT_LIST_COMPANIES: { error: "Token expired" } });
    const failure = await crm.list({ limit: 10 }).catch((error) => error);
    expect(failure).toBeInstanceOf(CrmUnavailable);
    expect(failure).not.toBeInstanceOf(CrmMissing);
  });
});

describe("Pipedrive", () => {
  it("lists organizations from where the last page stopped", async () => {
    const { crm, execute } = crmFor("pipedrive", {
      PIPEDRIVE_GET_ALL_ORGANIZATIONS: {
        data: [{ id: 9, name: "Acme Cargas", owner_id: { email: "ana@example.test" } }],
        additional_data: { pagination: { more_items_in_collection: true, next_start: 100 } },
      },
    });
    const page = await crm.list({ cursor: "0", limit: 100 });
    expect(page.items[0]).toMatchObject({
      externalId: "9",
      name: "Acme Cargas",
      ownerEmail: "ana@example.test",
      url: "https://app.pipedrive.com/organization/9",
    });
    expect(page.next).toBe("100");
    expect(sentTo(execute).args).toMatchObject({ limit: 100, start: 0 });
  });

  it("reads the notes of an organization with their author", async () => {
    const { crm } = crmFor("pipedrive", {
      PIPEDRIVE_GET_ALL_NOTES: {
        data: [
          {
            id: 3,
            content: "<div>Retornar sexta</div>",
            add_time: "2026-10-03 09:00:00",
            user: { name: "Ana" },
          },
        ],
      },
    });
    const page = await crm.notes("9", { limit: 50 });
    expect(page.items[0]).toMatchObject({
      externalId: "3",
      body: "Retornar sexta",
      authorName: "Ana",
    });
    expect(page.next).toBeNull();
  });

  it("does not search for a term too short to mean anything", async () => {
    const { crm, execute } = crmFor("pipedrive", {});
    expect(await crm.find({ name: "A" })).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("Salesforce", () => {
  it("escapes what it puts in a query", async () => {
    const { crm, execute } = crmFor("salesforce", { SALESFORCE_RUN_SOQL_QUERY: { records: [] } });
    await crm.find({ name: "D'Avila & Filhos" });
    expect(String(sentTo(execute).args.query)).toContain("Name LIKE '%D\\'Avila & Filhos%'");
  });

  it("pages by the id of the last company it read", async () => {
    const rows = [
      {
        Id: "001A",
        Name: "Acme",
        Website: "https://acme.example",
        Industry: "Transport",
        Type: "Customer",
      },
      { Id: "001B", Name: "Beta" },
    ];
    const { crm, execute } = crmFor("salesforce", { SALESFORCE_RUN_SOQL_QUERY: { records: rows } });
    const page = await crm.list({ limit: 2 });
    expect(page.items.map((entry) => entry.externalId)).toEqual(["001A", "001B"]);
    expect(page.items[0]).toMatchObject({
      website: "https://acme.example",
      sector: "Transport",
      stage: "Customer",
    });
    expect(page.next).toBe("001B");
    await crm.list({ cursor: "001B", limit: 2 });
    expect(String(sentTo(execute, 1).args.query)).toContain("WHERE Id > '001B'");
  });
});

describe("a CRM this does not read", () => {
  it("gives no provider for an app it has no words for", () => {
    expect(
      createComposioCrmProvider({
        composio: composioWith({}),
        spaceId: "ws",
        userId: "u1",
        connection: connection("rd_station_marketing"),
      }),
    ).toBeNull();
  });
});
