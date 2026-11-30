import { describe, expect, it } from "vitest";
import { SpaceMembersViewSchema, viewerMayCallRpc } from "./space-members.js";

describe("SpaceMembersViewSchema", () => {
  it("accepts a populated roster", () => {
    const parsed = SpaceMembersViewSchema.parse({
      members: [
        {
          userId: "user_owner",
          email: "kaue@althius.app",
          name: "Kauê",
          role: "owner",
          joinedAt: "2026-11-05T12:00:00.000Z",
          isYou: true,
        },
      ],
      invitations: [
        {
          id: "inv_1",
          email: "sdr@empresa.com.br",
          role: "member",
          status: "pending",
          expiresAt: "2026-11-12T12:00:00.000Z",
          createdAt: "2026-11-05T12:00:00.000Z",
          inviterName: "Kauê",
        },
      ],
      seats: { used: 2, limit: 5 },
      canManage: true,
      yourRole: "owner",
    });
    expect(parsed.members[0]?.email).toBe("kaue@althius.app");
    expect(parsed.invitations).toHaveLength(1);
  });
});

describe("viewerMayCallRpc", () => {
  it("lets a Leitor chat, read and change their own account", () => {
    for (const path of [
      ["threads", "send"],
      ["threads", "answer"],
      ["account", "update"],
      ["spaces", "list"],
      ["accounts", "list"],
      ["sequences", "list"],
    ]) {
      expect(viewerMayCallRpc(path), path.join(".")).toBe(true);
    }
  });

  it("refuses the writes whose verb is not an obvious one", () => {
    for (const path of [
      ["sequences", "end"],
      ["sequences", "answer"],
      ["funnelTriggers", "killAutopilot"],
      ["marketing", "engagement", "forget"],
      ["descoberta", "enqueueEnrichment"],
      ["crm", "check"],
      ["accounts", "update"],
      ["memory", "save"],
    ]) {
      expect(viewerMayCallRpc(path), path.join(".")).toBe(false);
    }
  });
});
