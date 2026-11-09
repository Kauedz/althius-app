import { describe, expect, it, vi } from "vitest";
import { deleteContacts } from "./accounts.js";

function setup(found: { id: string }[]) {
  const stepUpdate = vi.fn(async () => ({ count: 0 }));
  const contactDelete = vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => ({
    count: where.id.in.length,
  }));
  const tx = {
    targetContact: { findMany: vi.fn(async () => found), deleteMany: contactDelete },
    targetSequenceStep: { updateMany: stepUpdate },
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  return { prisma: prisma as never, stepUpdate, contactDelete };
}

describe("deleteContacts", () => {
  it("removes only the contacts of the space and skips the steps that were waiting for them", async () => {
    const { prisma, stepUpdate, contactDelete } = setup([{ id: "c1" }, { id: "c2" }]);
    const result = await deleteContacts(prisma, "space-1", ["c1", "c2", "from-another-space"]);
    expect(result).toEqual({ deleted: 2 });
    expect(stepUpdate).toHaveBeenCalledWith({
      where: { spaceId: "space-1", contactId: { in: ["c1", "c2"] }, status: "pending" },
      data: { status: "skipped" },
    });
    expect(contactDelete).toHaveBeenCalledWith({
      where: { spaceId: "space-1", id: { in: ["c1", "c2"] } },
    });
  });

  it("does nothing when none of the ids is a contact of the space", async () => {
    const { prisma, stepUpdate, contactDelete } = setup([]);
    expect(await deleteContacts(prisma, "space-1", ["nope"])).toEqual({ deleted: 0 });
    expect(stepUpdate).not.toHaveBeenCalled();
    expect(contactDelete).not.toHaveBeenCalled();
  });
});
