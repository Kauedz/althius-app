import { SpaceMembersViewSchema } from "@althius/contracts";
import { describe, expect, it } from "vitest";

describe("space members view contract", () => {
  it("describes an empty roster and a manager roster", () => {
    expect(
      SpaceMembersViewSchema.parse({
        members: [],
        invitations: [],
        seats: { used: 0, limit: null },
        canManage: false,
        yourRole: "member",
      }).members,
    ).toEqual([]);

    const populated = SpaceMembersViewSchema.parse({
      members: [
        {
          userId: "user_1",
          email: "kaue@althius.app",
          name: "Kauê",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
        {
          userId: "user_2",
          email: "sdr@empresa.com.br",
          name: "Ana Souza",
          role: "member",
          joinedAt: "2026-11-05T16:00:00.000Z",
          isYou: false,
        },
      ],
      invitations: [
        {
          id: "inv_1",
          email: "ae@empresa.com.br",
          role: "admin",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
        },
      ],
      seats: { used: 3, limit: 5 },
      canManage: true,
      yourRole: "owner",
    });
    expect(populated.seats.used).toBe(3);
    expect(populated.invitations[0]?.email).toBe("ae@empresa.com.br");
  });
});
