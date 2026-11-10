import { describe, expect, it, vi } from "vitest";
import {
  deleteOrganizationWithAccounts,
  OrganizationDeletionError,
} from "./organization-deletion.js";

type Fake = {
  members?: Array<{ userId: string; email: string }>;
  elsewhere?: Record<string, number>;
  bots?: number;
  computers?: number;
  missing?: boolean;
};

function setup(fake: Fake = {}) {
  const members = fake.members ?? [{ userId: "u1", email: "a@example.test" }];
  const deleteMany = vi.fn(async () => ({ count: 1 }));
  const deleteAccount = vi.fn(async (_userId: string) => {});
  const prisma = {
    organization: {
      findUnique: vi.fn(async () =>
        fake.missing
          ? null
          : {
              id: "org_1",
              name: "Acme Teste",
              members: members.map((member) => ({
                userId: member.userId,
                user: { email: member.email },
              })),
            },
      ),
      deleteMany,
    },
    member: {
      count: vi.fn(
        async ({ where }: { where: { userId: string } }) => fake.elsewhere?.[where.userId] ?? 0,
      ),
    },
    bot: { count: vi.fn(async () => fake.bots ?? 0) },
    computer: { count: vi.fn(async () => fake.computers ?? 0) },
  };
  const run = (name = "Acme Teste", operatorUserId = "operator") =>
    deleteOrganizationWithAccounts(
      { prisma: prisma as never, deleteAccount },
      { organizationId: "org_1", name, operatorUserId },
    );
  return { run, prisma, deleteAccount, deleteMany };
}

const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof OrganizationDeletionError ? error.failure : error),
  );

describe("deleteOrganizationWithAccounts", () => {
  it("deletes each account that is only in the workspace, then the workspace", async () => {
    const { run, deleteAccount, deleteMany } = setup({
      members: [
        { userId: "u1", email: "a@example.test" },
        { userId: "u2", email: "b@example.test" },
      ],
    });
    expect(await run()).toEqual({ deletedAccounts: 2 });
    expect(deleteAccount.mock.calls.map(([id]) => id)).toEqual(["u1", "u2"]);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "org_1" } });
  });

  it("accepts the name in any case, with spaces around it", async () => {
    const { run } = setup();
    expect(await run("  acme teste ")).toEqual({ deletedAccounts: 1 });
  });

  it("refuses when the name typed is not the workspace's, and touches nothing", async () => {
    const { run, deleteAccount, deleteMany } = setup();
    expect(await failureOf(run("Outra"))).toBe("name_mismatch");
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("refuses an unknown workspace", async () => {
    const { run } = setup({ missing: true });
    expect(await failureOf(run())).toBe("not_found");
  });

  it("refuses to delete the operator's own workspace", async () => {
    const { run, deleteAccount } = setup({
      members: [{ userId: "operator", email: "op@example.test" }],
    });
    expect(await failureOf(run())).toBe("own_organization");
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("refuses when an account also belongs to another workspace, and names it", async () => {
    const { run, deleteAccount } = setup({
      members: [
        { userId: "u1", email: "a@example.test" },
        { userId: "u2", email: "shared@example.test" },
      ],
      elsewhere: { u2: 1 },
    });
    const error = await run().catch((e) => e);
    expect(error).toBeInstanceOf(OrganizationDeletionError);
    expect((error as OrganizationDeletionError).failure).toBe("shared_members");
    expect((error as Error).message).toContain("shared@example.test");
    expect((error as Error).message).not.toContain("a@example.test");
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("deletes an empty workspace, but not one that still holds bots or computers", async () => {
    const empty = setup({ members: [] });
    expect(await empty.run()).toEqual({ deletedAccounts: 0 });
    expect(empty.deleteMany).toHaveBeenCalled();

    const busy = setup({ members: [], bots: 1 });
    expect(await failureOf(busy.run())).toBe("content_without_members");
    expect(busy.deleteMany).not.toHaveBeenCalled();
  });

  it("stops at the first account that fails to go, and keeps the workspace", async () => {
    const { run, deleteAccount, deleteMany } = setup({
      members: [
        { userId: "u1", email: "a@example.test" },
        { userId: "u2", email: "b@example.test" },
      ],
    });
    deleteAccount.mockRejectedValueOnce(new Error("sandbox did not answer"));
    await expect(run()).rejects.toThrow("sandbox did not answer");
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
