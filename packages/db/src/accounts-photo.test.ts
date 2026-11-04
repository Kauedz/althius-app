import { describe, expect, it, vi } from "vitest";
import { claimContactPhotoLookup, setContactPhoto, toContactDto } from "./accounts.js";

const NOW = new Date("2026-11-21T12:00:00.000Z");

function prismaWith(claimed: number, linkedinUrl: string | null = "https://linkedin.com/in/ada") {
  return {
    targetContact: {
      updateMany: vi.fn().mockResolvedValue({ count: claimed }),
      findFirst: vi.fn().mockResolvedValue(linkedinUrl ? { linkedinUrl } : null),
    },
  };
}

describe("claimContactPhotoLookup", () => {
  it("claims a contact with a profile and no photo, in one statement, and returns the profile", async () => {
    const prisma = prismaWith(1);
    expect(await claimContactPhotoLookup(prisma as never, "ws", "c1", NOW)).toBe(
      "https://linkedin.com/in/ada",
    );
    expect(prisma.targetContact.updateMany).toHaveBeenCalledWith({
      where: {
        id: "c1",
        spaceId: "ws",
        photo: null,
        linkedinUrl: { not: null },
        OR: [
          { photoCheckedAt: null },
          { photoCheckedAt: { lt: new Date("2026-11-20T12:00:00.000Z") } },
        ],
      },
      data: { photoCheckedAt: NOW },
    });
  });

  it("returns null when another instance already claimed it or there is nothing to look up", async () => {
    const prisma = prismaWith(0);
    expect(await claimContactPhotoLookup(prisma as never, "ws", "c1", NOW)).toBeNull();
    expect(prisma.targetContact.findFirst).not.toHaveBeenCalled();
  });
});

describe("setContactPhoto", () => {
  it("saves the photo inside the workspace only", async () => {
    const prisma = prismaWith(1);
    await setContactPhoto(prisma as never, "ws", "c1", "data:image/png;base64,AA==");
    expect(prisma.targetContact.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", spaceId: "ws" },
      data: { photo: "data:image/png;base64,AA==" },
    });
  });
});

describe("toContactDto", () => {
  it("carries the photo", () => {
    const dto = toContactDto({
      id: "c1",
      accountId: "a1",
      account: { name: "Acme" },
      name: "Ada",
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      photo: "data:image/png;base64,AA==",
      committeeRole: null,
      committeeStatus: null,
      createdAt: NOW,
    } as never);
    expect(dto.photo).toBe("data:image/png;base64,AA==");
  });
});
