import type { Actor } from "@althius/contracts";
import { LGPD_TERM_VERSION } from "@althius/contracts";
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

const now = new Date("2026-11-06T12:00:00.000Z");
const candidateRow = (overrides: Record<string, unknown> = {}) => ({
  id: "cand-1",
  spaceId: "space-1",
  name: "Acme Cargas",
  domain: "acme.example",
  legalIdentifier: null,
  cnpjRoot: null,
  segment: "Logística",
  location: null,
  reason: null,
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: "bot-1",
  createdByUserId: null,
  decidedByUserId: null,
  decidedAt: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

function setup(prisma: Record<string, unknown>) {
  const notify = vi.fn(async () => {});
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify, follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, notify };
}

describe("the data-responsibility term", () => {
  it("says it is not remembered yet, and records each agreement with the choice not to be asked again", async () => {
    const findFirst = vi.fn<() => Promise<unknown>>().mockResolvedValueOnce(null);
    const upsert = vi.fn(async () => ({}));
    const { client } = setup({ lgpdAcceptance: { findFirst, upsert } });
    expect(await client.lgpd.status({ kind: "discovery_send" })).toEqual({
      kind: "discovery_send",
      version: LGPD_TERM_VERSION,
      accepted: false,
    });
    expect(await client.lgpd.accept({ kind: "discovery_send" })).toMatchObject({ accepted: false });
    expect(await client.lgpd.accept({ kind: "discovery_send", remember: true })).toMatchObject({
      accepted: true,
    });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          spaceId: "space-1",
          userId: "user-1",
          kind: "discovery_send",
          termVersion: LGPD_TERM_VERSION,
          remember: true,
        }),
      }),
    );
  });
});

describe("sending a candidate to Accounts", () => {
  it("is refused without the acceptance, and nothing is touched", async () => {
    const candidate = { findFirst: vi.fn(), updateMany: vi.fn() };
    const account = { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
    const { client, notify } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: candidate,
      targetAccount: account,
    });
    await expect(client.discovery.send({ id: "cand-1" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "LGPD_ACCEPTANCE_REQUIRED",
    });
    expect(candidate.updateMany).not.toHaveBeenCalled();
    expect(account.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("creates the account once the term is accepted, and tells the followers", async () => {
    const row = candidateRow();
    const createdAccount = { id: "acc-9", legalIdentifier: null, location: null };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => ({ remember: true, acceptedAt: now })) },
      discoveryCandidate: { findFirst: vi.fn(async () => row), updateMany },
      targetAccount: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => createdAccount),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    });
    expect(await client.discovery.send({ id: "cand-1" })).toEqual({ accountId: "acc-9" });
    expect(notify).toHaveBeenCalledWith("space-1");
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ accountId: "acc-9" }) }),
    );
  });

  it("answers that a candidate already decided cannot be decided again", async () => {
    const { client } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => ({ remember: true, acceptedAt: now })) },
      discoveryCandidate: {
        findFirst: vi.fn(async () => candidateRow({ status: "sent" })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      targetAccount: { create: vi.fn() },
    });
    await expect(client.discovery.send({ id: "cand-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "This candidate was already decided.",
    });
  });
});

describe("the candidate list", () => {
  it("lists the workspace's candidates only, newest first, and can filter by status", async () => {
    const findMany = vi.fn(async () => [candidateRow()]);
    const { client } = setup({ discoveryCandidate: { findMany } });
    const rows = await client.discovery.list({ status: "new" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Acme Cargas", status: "new", source: "bot" });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "space-1", status: "new" } }),
    );
  });

  it("never carries a person's data: only company fields reach the screen", async () => {
    const { client } = setup({
      discoveryCandidate: { findMany: vi.fn(async () => [candidateRow()]) },
    });
    const [row] = await client.discovery.list({});
    expect(Object.keys(row ?? {}).sort()).toEqual([
      "accountId",
      "createdAt",
      "createdByBotId",
      "createdByUserId",
      "domain",
      "id",
      "legalIdentifier",
      "location",
      "name",
      "reason",
      "segment",
      "source",
      "status",
    ]);
  });

  it("adds one by hand as a manual candidate", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
      candidateRow({ ...data, id: "cand-2", source: "manual", createdByBotId: null }),
    );
    const { client } = setup({
      discoveryExclusion: { findFirst: vi.fn(async () => null) },
      targetAccount: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    const result = await client.discovery.add({ name: "Beta", domain: "beta.example" });
    expect(result).toMatchObject({
      result: "added",
      candidate: { name: "Beta", source: "manual" },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ source: "manual", createdByUserId: "user-1" }),
    });
  });

  it("refuses a site that is not one", async () => {
    const { client } = setup({});
    await expect(client.discovery.add({ name: "Beta", domain: "beta" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
