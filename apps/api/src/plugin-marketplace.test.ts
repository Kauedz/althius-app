import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-fixture",
  userId: "user-fixture",
  email: "fixture@example.test",
  isDeploymentOwner: false,
};
const approved = {
  name: "Notes",
  description: "Reviewed notes.",
  logo: "https://example.test/notes.svg",
  website: null,
  source: "https://github.com/xai-org/plugin-marketplace#notes",
  pinnedSource: `https://github.com/xai-org/plugin-marketplace@${"b".repeat(40)}#notes`,
  hasConnector: false,
  skillCount: 1,
};
function setup(approvedRows: (typeof approved)[] = []) {
  const router = createRouter({
    prisma: {
      pluginSubmission: { findMany: async () => approvedRows },
      user: { findUnique: async () => ({ email: actor.email, emailVerified: true }) },
    } as never,
    env: {
      webOrigin: "http://localhost:5173",
      defaultProvider: "fake",
      defaultModel: "fake",
      adminEmails: ["admin@example.test"],
    },
    dataDir: "/tmp/marketplace-rpc-test",
  } as unknown as RouterDeps);
  return {
    client: (current: Actor | null) => createRouterClient(router, { context: { actor: current } }),
  };
}
describe("marketplace RPC", () => {
  it("requires authentication", async () => {
    const { client } = setup();
    await expect(client(null).marketplace.catalog({ query: "" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
  it("lists nothing when no submission was approved: there is no public registry behind it", async () => {
    const { client } = setup();
    expect(await client(actor).marketplace.catalog({ query: "" })).toEqual({
      entries: [],
      unavailableRegistries: [],
      skippedEntries: 0,
    });
  });
  it("lists the reviewed submissions, found by what they say", async () => {
    const { client } = setup([approved]);
    const found = await client(actor).marketplace.catalog({ query: "notes" });
    expect(found.entries.map((row) => [row.registry, row.description])).toEqual([
      ["Althius", "Reviewed notes."],
    ]);
    expect((await client(actor).marketplace.catalog({ query: "missing" })).entries).toEqual([]);
  });
  it("keeps submissions to admins", async () => {
    const { client } = setup();
    await expect(
      client(actor).marketplace.submissions({ status: "pending" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
