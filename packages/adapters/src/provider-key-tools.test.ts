import { describe, expect, it, vi } from "vitest";
import { providerKeyRemove, providerKeysList } from "./provider-key-tools.js";

/** Provider configs kept in memory; a stored key is any row under the provider's id for the space. */
function table(ids: string[]) {
  const rows = new Set(ids);
  return {
    rows,
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        rows.has(where.id) ? { id: where.id, ciphertext: "sealed" } : null,
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        rows.delete(where.id);
        return { count: 1 };
      }),
    },
  };
}

const secrets = { load: vi.fn(), save: vi.fn() } as never;

describe("the bot's provider key tools", () => {
  it("says which providers are connected without showing a key", async () => {
    const db = table(["workspace-treg:s1", "workspace-direct-tomba:s1", "workspace-kipflow:s2"]);
    const listed = await providerKeysList(db as never, secrets, "s1");
    expect(listed).toEqual({
      providers: [
        { provider: "treg", connected: true },
        { provider: "kipflow", connected: false },
        { provider: "speedio", connected: false },
        { provider: "driva", connected: false },
        { provider: "lusha", connected: false },
        { provider: "tomba", connected: true },
      ],
    });
    expect(JSON.stringify(listed)).not.toContain("sealed");
  });

  it("disconnects one provider and refuses an unknown one", async () => {
    const db = table(["workspace-treg:s1"]);
    expect(await providerKeyRemove(db as never, secrets, "s1", { provider: "treg" })).toEqual({
      removed: true,
      provider: "treg",
    });
    expect(db.rows.has("workspace-treg:s1")).toBe(false);
    expect(await providerKeyRemove(db as never, secrets, "s1", { provider: "treg" })).toMatchObject(
      { removed: false },
    );
    expect(
      await providerKeyRemove(db as never, secrets, "s1", { provider: "apollo" }),
    ).toMatchObject({ error: expect.stringContaining("provider must be one of") });
  });
});
