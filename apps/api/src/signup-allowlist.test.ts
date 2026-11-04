import { describe, expect, it, vi } from "vitest";
import { normalizeAllowlistEntry, SignupAllowlist } from "./signup-allowlist.js";

function setup(rows: Array<{ entry: string }> = [], envList: string | undefined = undefined) {
  const store = [...rows];
  const prisma = {
    signupAllowlistEntry: {
      findMany: vi.fn(async () => store.map((row) => ({ ...row }))),
      create: vi.fn(async ({ data }: { data: { entry: string } }) => {
        if (store.some((row) => row.entry === data.entry)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        store.push({ entry: data.entry });
      }),
      deleteMany: vi.fn(async ({ where }: { where: { entry: string } }) => {
        const index = store.findIndex((row) => row.entry === where.entry);
        if (index >= 0) store.splice(index, 1);
      }),
    },
  };
  return { prisma, list: new SignupAllowlist(prisma as never, envList), store };
}

describe("normalizeAllowlistEntry", () => {
  it("keeps an email or an @domain, lower-cased and trimmed", () => {
    expect(normalizeAllowlistEntry("  Ada@Acme.test ")).toBe("ada@acme.test");
    expect(normalizeAllowlistEntry("@Acme.test")).toBe("@acme.test");
  });

  it("refuses anything else", () => {
    for (const bad of [
      "",
      "acme.test",
      "@",
      "a@",
      "a b@acme.test",
      "a@b@c.test",
      "@a b.test",
      "*",
    ]) {
      expect(normalizeAllowlistEntry(bad)).toBeNull();
    }
  });
});

describe("SignupAllowlist", () => {
  it("is empty, which means open, until something is allowed", async () => {
    const { list } = setup();
    await list.refresh();
    expect(list.value).toBeUndefined();
  });

  it("merges the environment's list with the one managed in the app, once each", async () => {
    const { list } = setup(
      [{ entry: "@acme.test" }, { entry: "ops@x.test" }],
      "ops@x.test, @beta.test",
    );
    await list.refresh();
    expect(list.value?.split(",").sort()).toEqual(["@acme.test", "@beta.test", "ops@x.test"]);
  });

  it("applies an added entry at once, in this process, without a restart", async () => {
    const { list } = setup();
    await list.add(" @Client.test ");
    expect(list.value).toBe("@client.test");
    expect(await list.entries()).toEqual(["@client.test"]);
  });

  it("treats adding the same entry twice as adding it once", async () => {
    const { list, store } = setup();
    await list.add("a@b.test");
    await list.add("a@b.test");
    expect(store).toHaveLength(1);
  });

  it("refuses an entry that is not an email or a domain, saving nothing", async () => {
    const { list, prisma } = setup();
    await expect(list.add("everyone")).rejects.toThrow("Not an email or a domain");
    expect(prisma.signupAllowlistEntry.create).not.toHaveBeenCalled();
  });

  it("removes an entry, and the environment's own entries stay", async () => {
    const { list } = setup([{ entry: "@acme.test" }], "@beta.test");
    await list.refresh();
    await list.remove("@acme.test");
    expect(list.value).toBe("@beta.test");
  });

  it("keeps the last list it knew when the database cannot be read", async () => {
    const { list, prisma } = setup([{ entry: "@acme.test" }]);
    await list.refresh();
    prisma.signupAllowlistEntry.findMany.mockRejectedValueOnce(new Error("down") as never);
    await expect(list.refresh()).resolves.toBeUndefined();
    expect(list.value).toBe("@acme.test");
  });
});
