import type { SecretStore } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceKipflowSettings } from "./workspace-br-committee-connectors.js";
import { WorkspaceTregSettings } from "./workspace-treg-connector.js";

/** Two organizations: org-a has a shared space and a private one, org-b one space. */
function orgVault() {
  const spaces: Record<string, string> = { shared: "org-a", private: "org-a", other: "org-b" };
  const rows = new Map<string, { id: string; ciphertext: string; updatedAt: Date }>();
  let clock = 0;
  const matches = (id: string, where: { id: string | { in: string[] } }) =>
    typeof where.id === "string" ? id === where.id : where.id.in.includes(id);
  const prisma = {
    space: {
      findMany: vi.fn(
        async ({ where }: { where: { organization: { spaces: { some: { id: string } } } } }) => {
          const org = spaces[where.organization.spaces.some.id];
          return Object.keys(spaces)
            .filter((id) => spaces[id] === org)
            .map((id) => ({ id }));
        },
      ),
    },
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        [...rows.values()]
          .filter((row) => matches(row.id, where))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
        }: {
          where: { id: string };
          create: { id: string; ciphertext: string };
        }) => {
          const row = { ...create, updatedAt: new Date(++clock) };
          rows.set(where.id, row);
          return row;
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string | { in: string[] } } }) => {
        let count = 0;
        for (const id of [...rows.keys()]) if (matches(id, where) && rows.delete(id)) count += 1;
        return { count };
      }),
    },
  };
  const secrets = {
    put: vi.fn(async (plain: string, _ctx: unknown, opts?: { recordId?: string }) => ({
      ciphertext: `enc:${opts?.recordId ?? ""}:${plain}`,
    })),
    load: vi.fn(async (ciphertext: string, recordId?: string) => {
      const prefix = `enc:${recordId ?? ""}:`;
      if (!ciphertext.startsWith(prefix)) throw new Error("record mismatch");
      return ciphertext.slice(prefix.length);
    }),
  } as unknown as SecretStore;
  return { prisma, secrets, rows };
}

const ctx = {
  operationId: "t",
  traceId: "t",
  spaceId: "shared",
  userId: "u1",
  signal: new AbortController().signal,
};
const ok = vi.fn(async () => new Response("{}", { status: 200 }));

describe("provider keys are shared across the spaces of one organization", () => {
  it("a key saved in one space works in every space of the organization, and only there", async () => {
    const { prisma, secrets } = orgVault();
    const treg = new WorkspaceTregSettings(prisma as never, secrets, { fetch: ok as never });
    await treg.save("shared", { token: "treg-key" }, ctx as never);
    await expect(treg.resolve("private")).resolves.toMatchObject({ token: "treg-key" });
    await expect(treg.configured("private")).resolves.toBe(true);
    await expect(treg.configured("other")).resolves.toBe(false);
    await expect(treg.resolve("other")).resolves.toBeUndefined();
  });

  it("saving again from another space replaces the key, and disconnecting removes it everywhere", async () => {
    const { prisma, secrets, rows } = orgVault();
    const kipflow = new WorkspaceKipflowSettings(prisma as never, secrets, { fetch: ok as never });
    await kipflow.save("shared", { token: "first" }, ctx as never);
    await kipflow.save("private", { token: "second" }, ctx as never);
    expect([...rows.keys()]).toEqual(["workspace-kipflow:private"]);
    await expect(kipflow.resolve("shared")).resolves.toEqual({ token: "second" });
    await kipflow.remove("shared");
    await expect(kipflow.configured("private")).resolves.toBe(false);
  });
});
