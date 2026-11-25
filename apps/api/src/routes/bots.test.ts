import { PRIMARY_BOT_SPAWN_KEY } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { botsRoutes, refuseReservedPrimaryBotName } from "./bots.js";

const actor = {
  userId: "u1",
  spaceId: "s1",
  email: "u@example.test",
  isDeploymentOwner: false,
};

function routesFor(existing: Record<string, unknown>) {
  const authed = new Proxy(
    {},
    {
      get: () =>
        new Proxy(
          {},
          {
            get: () => ({ handler: (fn: unknown) => fn }),
          },
        ),
    },
  );
  return botsRoutes({
    deps: {},
    repos: { getBot: vi.fn(async () => existing) },
    botModelValidation: () => ({}),
    agentImportServices: {},
    authed,
  } as never) as unknown as {
    bots: {
      importCreate: (input: { context: unknown; input: unknown }) => Promise<unknown>;
      update: (input: { context: unknown; input: unknown }) => Promise<unknown>;
    };
  };
}

describe("reserved primary bot name", () => {
  it("blocks specialists but leaves the primary bot alone", () => {
    expect(() => refuseReservedPrimaryBotName({ name: "Orbe" })).toThrow(/reserved/);
    expect(() => refuseReservedPrimaryBotName({ name: "Orb" })).toThrow(/reserved/);
    expect(() =>
      refuseReservedPrimaryBotName({ name: "Orbe", spawnKey: PRIMARY_BOT_SPAWN_KEY }),
    ).not.toThrow();
    expect(() => refuseReservedPrimaryBotName({ name: "Helper" })).not.toThrow();
  });

  it("refuses a reserved name in importCreate", async () => {
    const routes = routesFor({ id: "bot-1", name: "Helper", spawnKey: null });
    await expect(
      routes.bots.importCreate({ context: { actor }, input: { name: "Orbe" } }),
    ).rejects.toThrow(/reserved/);
  });

  it("refuses a reserved name when a specialist is updated", async () => {
    const routes = routesFor({ id: "bot-1", name: "Helper", spawnKey: null });
    await expect(
      routes.bots.update({
        context: { actor },
        input: { botId: "bot-1", name: "Orbe" },
      }),
    ).rejects.toThrow(/reserved/);
  });
});
