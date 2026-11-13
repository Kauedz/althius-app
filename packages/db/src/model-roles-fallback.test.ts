import { describe, expect, it, vi } from "vitest";
import { appliedModelRole, endEmptyModelOverrides } from "./model-roles.js";

type Row = {
  role: string;
  position: number;
  provider: string;
  modelId: string;
  thinkingLevel: string | null;
  credentialId: string | null;
};

const scope = { userId: "user-1", spaceId: "space-1" };
const sonnet: Row = {
  role: "main",
  position: 0,
  provider: "anthropic",
  modelId: "claude-sonnet-5-5",
  thinkingLevel: null,
  credentialId: "cred-1",
};
const luna: Row = {
  role: "main",
  position: 0,
  provider: "openai-codex",
  modelId: "gpt-6-luna",
  thinkingLevel: null,
  credentialId: "cred-2",
};

/** A stand-in for the two copies of a member's models and the Space's choice to keep its own. */
function database(input: { overrides: boolean; account: Row[]; space: Row[] }) {
  const table = (rows: Row[]) => ({
    findMany: vi.fn(async ({ where }: { where: { role?: string } }) =>
      rows.filter((row) => !where.role || row.role === where.role),
    ),
  });
  return {
    spaceSettingOverride: {
      findUnique: vi.fn(async () => (input.overrides ? { setting: "models" } : null)),
    },
    userModelRoleChoice: table(input.account),
    spaceModelRoleChoice: table(input.space),
  } as never;
}

describe("the models that apply in a Space", () => {
  it("follows the account's when the Space keeps its own models but holds none", async () => {
    const main = await appliedModelRole(
      database({ overrides: true, account: [sonnet], space: [] }),
      scope,
      "main",
    );
    expect(main.primary).toMatchObject({ provider: "anthropic", modelId: "claude-sonnet-5-5" });
  });

  it("uses the Space's own model when it has one", async () => {
    const main = await appliedModelRole(
      database({ overrides: true, account: [sonnet], space: [luna] }),
      scope,
      "main",
    );
    expect(main.primary).toMatchObject({ provider: "openai-codex", modelId: "gpt-6-luna" });
  });

  it("keeps a Space's own backups even when it holds no main model", async () => {
    const backup: Row = { ...luna, position: 1 };
    const main = await appliedModelRole(
      database({ overrides: true, account: [sonnet], space: [backup] }),
      scope,
      "main",
    );
    expect(main.primary).toBeNull();
    expect(main.backups).toHaveLength(1);
  });

  it("uses the account's when the Space keeps nothing of its own", async () => {
    const main = await appliedModelRole(
      database({ overrides: false, account: [sonnet], space: [] }),
      scope,
      "main",
    );
    expect(main.primary).toMatchObject({ provider: "anthropic" });
  });

  it("returns the Space's copy as it is, empty, when that copy is asked for by name", async () => {
    const main = await appliedModelRole(
      database({ overrides: true, account: [sonnet], space: [] }),
      scope,
      "main",
      "space",
    );
    expect(main.primary).toBeNull();
  });

  it("has no model when neither copy holds one, so the deployment's defaults apply", async () => {
    const main = await appliedModelRole(
      database({ overrides: true, account: [], space: [] }),
      scope,
      "main",
    );
    expect(main.primary).toBeNull();
  });
});

describe("ending the copies of the models that were left empty", () => {
  function transaction(counts: Record<string, number>) {
    const deleted: unknown[] = [];
    const tx = {
      spaceSettingOverride: {
        findMany: vi.fn(async () => Object.keys(counts).map((spaceId) => ({ spaceId }))),
        delete: vi.fn(async (args: unknown) => deleted.push(args)),
      },
      spaceModelRoleChoice: {
        count: vi.fn(async ({ where }: { where: { spaceId: string } }) => counts[where.spaceId]),
      },
    };
    return { tx: tx as never, deleted };
  }

  it("ends the copy of a Space with no models left and keeps the ones that still have some", async () => {
    const { tx, deleted } = transaction({ empty: 0, kept: 2 });
    await endEmptyModelOverrides(tx, "user-1");
    expect(deleted).toEqual([
      {
        where: {
          spaceId_userId_setting: { spaceId: "empty", userId: "user-1", setting: "models" },
        },
      },
    ]);
  });

  it("does nothing when no Space keeps its own models", async () => {
    const { tx, deleted } = transaction({});
    await endEmptyModelOverrides(tx, "user-1");
    expect(deleted).toEqual([]);
  });
});
