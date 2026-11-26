import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "../router.js";

function setup() {
  const saveTreg = vi.fn(async () => {});
  const removeTreg = vi.fn(async () => {});
  const saveKipflow = vi.fn(async () => {});
  const removeKipflow = vi.fn(async () => {});
  const prisma = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        email: where.id === "admin-1" ? "admin@example.test" : "member@example.test",
        emailVerified: true,
      })),
    },
  };
  const router = createRouter({
    prisma,
    env: { adminEmails: ["admin@example.test"] },
    workspaceTreg: { configured: async () => true, save: saveTreg, remove: removeTreg },
    workspaceKipflow: { configured: async () => true, save: saveKipflow, remove: removeKipflow },
  } as unknown as RouterDeps);
  const client = (userId: string) =>
    createRouterClient(router, {
      context: { actor: { userId, spaceId: "space-1" } } as never,
    });
  return { client, saveTreg, removeTreg, saveKipflow, removeKipflow };
}

describe("workspace BYOK setup", () => {
  it("allows only the space's Dono or an admin to save or remove workspace credentials", async () => {
    const { client, saveTreg, removeTreg, saveKipflow, removeKipflow } = setup();
    const member = client("member-1");

    await expect(member.enrichmentSetup.saveWorkspaceTreg({ token: "token-1" })).rejects.toThrow(
      /Só o Dono/,
    );
    await expect(member.enrichmentSetup.removeWorkspaceTreg()).rejects.toThrow(/Só o Dono/);
    await expect(
      member.enrichmentSetup.saveWorkspaceCommitteeProvider({
        provider: "kipflow",
        token: "token-1",
      }),
    ).rejects.toThrow(/Só o Dono/);
    await expect(
      member.enrichmentSetup.removeWorkspaceCommitteeProvider({ provider: "kipflow" }),
    ).rejects.toThrow(/Só o Dono/);

    expect(saveTreg).not.toHaveBeenCalled();
    expect(removeTreg).not.toHaveBeenCalled();
    expect(saveKipflow).not.toHaveBeenCalled();
    expect(removeKipflow).not.toHaveBeenCalled();
  });

  it("lets an admin save and remove workspace credentials with scoped context", async () => {
    const { client, saveTreg, removeTreg, saveKipflow, removeKipflow } = setup();
    const admin = client("admin-1");

    await expect(admin.enrichmentSetup.saveWorkspaceTreg({ token: "token-1" })).resolves.toEqual({
      ok: true,
    });
    expect(saveTreg).toHaveBeenCalledWith(
      "space-1",
      { token: "token-1" },
      expect.objectContaining({ userId: "admin-1", spaceId: "space-1" }),
    );

    await expect(admin.enrichmentSetup.removeWorkspaceTreg()).resolves.toEqual({ ok: true });
    expect(removeTreg).toHaveBeenCalledWith("space-1");

    await expect(
      admin.enrichmentSetup.saveWorkspaceCommitteeProvider({
        provider: "kipflow",
        token: "token-1",
      }),
    ).resolves.toEqual({ ok: true });
    expect(saveKipflow).toHaveBeenCalledWith(
      "space-1",
      { token: "token-1" },
      expect.objectContaining({ userId: "admin-1", spaceId: "space-1" }),
    );

    await expect(
      admin.enrichmentSetup.removeWorkspaceCommitteeProvider({ provider: "kipflow" }),
    ).resolves.toEqual({ ok: true });
    expect(removeKipflow).toHaveBeenCalledWith("space-1");
  });

  it("does not leak provider errors from workspace credential handlers", async () => {
    const { client, saveTreg, removeTreg, saveKipflow, removeKipflow } = setup();
    const admin = client("admin-1");

    saveTreg.mockRejectedValueOnce(new Error("upstream secret detail"));
    await expect(admin.enrichmentSetup.saveWorkspaceTreg({ token: "token-1" })).rejects.toThrow(
      "Could not save this key",
    );

    removeTreg.mockRejectedValueOnce(new Error("upstream secret detail"));
    await expect(admin.enrichmentSetup.removeWorkspaceTreg()).rejects.toThrow(
      "Could not remove this key",
    );

    saveKipflow.mockRejectedValueOnce(new Error("upstream secret detail"));
    await expect(
      admin.enrichmentSetup.saveWorkspaceCommitteeProvider({
        provider: "kipflow",
        token: "token-1",
      }),
    ).rejects.toThrow("Could not save credentials");

    removeKipflow.mockRejectedValueOnce(new Error("upstream secret detail"));
    await expect(
      admin.enrichmentSetup.removeWorkspaceCommitteeProvider({ provider: "kipflow" }),
    ).rejects.toThrow("Could not remove credentials");
  });
});
