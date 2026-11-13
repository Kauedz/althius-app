import type { ConnectorCall, ConnectorEvent } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { CRM_APPS, createCompanyInCrm, crmLabel, sendAccountToCrm } from "./composio-crm.js";

const account = {
  name: "Acme Cargas",
  domain: "acme.example",
  segment: "Logística",
  address: "Av. Paulista, 1000, Bela Vista, São Paulo - SP",
};

const connection = (provider: string) => ({
  id: "conn-1",
  provider,
  displayName: provider,
  providerRef: null,
});

function setup(events: ConnectorEvent[], throwing?: Error) {
  const execute = vi.fn(async function* (_call: ConnectorCall, _context: unknown) {
    if (throwing) throw throwing;
    yield* events;
  });
  return { execute };
}

describe("createCompanyInCrm", () => {
  const send = async (data: unknown) => {
    const { execute } = setup([{ type: "result", data }]);
    return createCompanyInCrm({
      composio: { execute },
      spaceId: "ws-1",
      userId: "u-1",
      connection: connection("hubspot"),
      account,
    });
  };

  it("says which record the CRM made, wherever the CRM put its id", async () => {
    expect(await send({ id: "123" })).toEqual({ ok: true, externalId: "123" });
    expect(await send({ id: 456 })).toEqual({ ok: true, externalId: "456" });
    expect(await send({ data: { response_data: { id: "789" } }, successful: true })).toEqual({
      ok: true,
      externalId: "789",
    });
    expect(await send(JSON.stringify({ details: { Id: "001X" } }))).toEqual({
      ok: true,
      externalId: "001X",
    });
  });

  it("still says it was sent when the CRM did not name the record", async () => {
    expect(await send({ message: "created" })).toEqual({ ok: true, externalId: null });
  });
});

describe("sendAccountToCrm", () => {
  it("formats and sends an account to HubSpot", async () => {
    const { execute } = setup([{ type: "result", data: { id: "123" } }]);
    const ok = await sendAccountToCrm({
      composio: { execute },
      spaceId: "ws-1",
      userId: "u-1",
      connection: connection("hubspot"),
      account,
    });
    expect(ok).toBe(true);
    const [call] = execute.mock.calls[0] as unknown as [ConnectorCall];
    expect(call.tool).toBe("HUBSPOT_CREATE_COMPANY");
    expect(call.args).toEqual({ name: "Acme Cargas", domain: "acme.example" });
  });

  it("formats and sends an organization to Pipedrive", async () => {
    const { execute } = setup([{ type: "result", data: { id: "456" } }]);
    const ok = await sendAccountToCrm({
      composio: { execute },
      spaceId: "ws-1",
      userId: "u-1",
      connection: connection("pipedrive"),
      account,
    });
    expect(ok).toBe(true);
    const [call] = execute.mock.calls[0] as unknown as [ConnectorCall];
    expect(call.tool).toBe("PIPEDRIVE_ADD_AN_ORGANIZATION");
    expect(call.args).toEqual({
      name: "Acme Cargas",
      address: "Av. Paulista, 1000, Bela Vista, São Paulo - SP",
    });
  });

  it("formats and sends an account to Salesforce", async () => {
    const { execute } = setup([{ type: "result", data: { id: "789" } }]);
    const ok = await sendAccountToCrm({
      composio: { execute },
      spaceId: "ws-1",
      userId: "u-1",
      connection: connection("salesforce"),
      account,
    });
    expect(ok).toBe(true);
    const [call] = execute.mock.calls[0] as unknown as [ConnectorCall];
    expect(call.tool).toBe("SALESFORCE_CREATE_ACCOUNT");
    expect(call.args).toEqual({
      name: "Acme Cargas",
      website: "https://acme.example",
      industry: "Logística",
    });
  });

  it("returns false on error without throwing", async () => {
    const { execute } = setup([{ type: "error", message: "Failed" }]);
    const ok = await sendAccountToCrm({
      composio: { execute },
      spaceId: "ws-1",
      userId: "u-1",
      connection: connection("hubspot"),
      account,
    });
    expect(ok).toBe(false);
  });
});

describe("CRM metadata", () => {
  it("labels known and unknown providers correctly", () => {
    expect(CRM_APPS.hubspot?.label).toBe("HubSpot");
    expect(crmLabel("pipedrive")).toBe("Pipedrive");
    expect(crmLabel("other")).toBe("other");
  });
});
