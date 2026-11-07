import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@example.test",
  isDeploymentOwner: false,
};

function setup(
  prisma: Record<string, unknown>,
  integrationSettings?: { resolve: (id: string) => Promise<unknown> },
) {
  const notify = vi.fn(async () => {});
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify, follow: vi.fn() },
      integrationSettings: integrationSettings ?? {
        resolve: async () => ({
          execute: vi.fn(async function* () {
            yield { type: "result", data: {} };
          }),
        }),
      },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, notify };
}

describe("CRM destinations", () => {
  it("lists only the active CRMs connected in Composio", async () => {
    const findMany = vi.fn(async () => [
      { id: "conn-1", provider: "hubspot" },
      { id: "conn-2", provider: "pipedrive" },
    ]);
    const { client } = setup({ connection: { findMany } });
    const destinations = await client.crm.destinations();
    expect(destinations).toEqual([
      { id: "conn-1", provider: "hubspot", label: "HubSpot" },
      { id: "conn-2", provider: "pipedrive", label: "Pipedrive" },
    ]);
  });
});

describe("sending accounts to CRM", () => {
  it("sends each account, updates the CRM metadata and notifies the space", async () => {
    const findFirst = vi.fn(async () => ({
      id: "conn-1",
      provider: "hubspot",
      displayName: "HubSpot",
      providerRef: null,
    }));
    const findMany = vi.fn(async () => [
      { id: "acc-1", name: "Acme", domain: "acme.example", segment: "Logística", location: null },
      { id: "acc-2", name: "Beta", domain: "beta.example", segment: "Engenharia", location: null },
    ]);
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const execute = vi.fn(async function* () {
      yield { type: "result", data: {} };
    });
    const { client, notify } = setup(
      { connection: { findFirst }, targetAccount: { findMany, updateMany } },
      { resolve: async () => ({ execute }) },
    );

    const result = await client.crm.send({
      connectionId: "conn-1",
      accountIds: ["acc-1", "acc-2"],
    });

    expect(result).toEqual({ sent: 2, failed: [] });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("reports when an account failed to send to the CRM", async () => {
    const findFirst = vi.fn(async () => ({
      id: "conn-1",
      provider: "hubspot",
      displayName: "HubSpot",
      providerRef: null,
    }));
    const findMany = vi.fn(async () => [
      { id: "acc-1", name: "Acme", domain: "acme.example", segment: "Logística", location: null },
    ]);
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const execute = vi.fn(async function* () {
      yield { type: "error", message: "Refused" };
    });
    const { client } = setup(
      { connection: { findFirst }, targetAccount: { findMany, updateMany } },
      { resolve: async () => ({ execute }) },
    );

    const result = await client.crm.send({
      connectionId: "conn-1",
      accountIds: ["acc-1"],
    });

    expect(result).toEqual({ sent: 0, failed: ["acc-1"] });
    expect(updateMany).not.toHaveBeenCalled();
  });
});
