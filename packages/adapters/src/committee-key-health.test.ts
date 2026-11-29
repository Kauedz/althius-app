import { describe, expect, it, vi } from "vitest";
import {
  committeeKeysToReconnect,
  connectedCommitteeSources,
} from "./committee-connected-providers.js";
import {
  rejectedCommitteeKeys,
  setCommitteeKeyRejected,
  watchKeyRejections,
} from "./committee-key-health.js";

/** A table of provider configs kept in memory: just what the health notes use. */
function table(initial: string[] = []) {
  const ids = new Set(initial);
  return {
    ids,
    integrationProviderConfig: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter((id) => ids.has(id)).map((id) => ({ id })),
      ),
      upsert: vi.fn(async ({ create }: { create: { id: string } }) => {
        ids.add(create.id);
      }),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        ids.delete(where.id);
      }),
    },
  };
}

describe("a provider key the service turns away", () => {
  it("is noted, listed and forgotten per space and provider", async () => {
    const db = table();
    await setCommitteeKeyRejected(db as never, "kipflow", "ws-1", true);
    await setCommitteeKeyRejected(db as never, "tomba", "ws-2", true);
    expect([...(await rejectedCommitteeKeys(db as never, "ws-1"))]).toEqual(["kipflow"]);
    await setCommitteeKeyRejected(db as never, "kipflow", "ws-1", false);
    expect((await rejectedCommitteeKeys(db as never, "ws-1")).size).toBe(0);
    expect([...(await rejectedCommitteeKeys(db as never, "ws-2"))]).toEqual(["tomba"]);
  });

  it("is told to the bot as a connection to renew", async () => {
    const db = table();
    await setCommitteeKeyRejected(db as never, "speedio", "ws-1", true);
    expect(await committeeKeysToReconnect({ prisma: db as never, spaceId: "ws-1" })).toEqual([
      "speedio",
    ]);
  });

  it("is seen on a 401 or 403 and on nothing else", async () => {
    const onRejected = vi.fn();
    const answers = [200, 404, 429, 500, 401, 403];
    const base = vi.fn(async () => new Response("{}", { status: answers.shift() ?? 200 }));
    const watched = watchKeyRejections(base as never, onRejected);
    for (let i = 0; i < 6; i += 1) await watched("https://example.test");
    expect(onRejected).toHaveBeenCalledTimes(2);
  });

  it("leaves the provider out of the search until its key is saved again", async () => {
    const db = table(["rejected:workspace-treg:ws-1"]);
    const sources = await connectedCommitteeSources({
      prisma: { connection: { findMany: async () => [] }, ...db } as never,
      composio: undefined,
      spaceId: "ws-1",
      workspaceTreg: {
        configured: async () => true,
        resolve: async () => ({ baseUrl: "https://treg.to", token: "key" }),
      },
    });
    expect([...sources.keys()]).toEqual([]);
    db.ids.clear();
    const again = await connectedCommitteeSources({
      prisma: { connection: { findMany: async () => [] }, ...db } as never,
      composio: undefined,
      spaceId: "ws-1",
      workspaceTreg: {
        configured: async () => true,
        resolve: async () => ({ baseUrl: "https://treg.to", token: "key" }),
      },
    });
    expect([...again.keys()]).toEqual(["treg"]);
  });
});
