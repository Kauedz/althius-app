import { describe, expect, it, vi } from "vitest";
import type { MatrixPortalDb } from "./portals.js";
import { bridgeOfInviter, createMatrixPortals, joinPendingPortals } from "./portals.js";

const OWNER = "@althius_u1:althius.local";

function setup(options: {
  members: string[];
  identify?: (identifier: string) => { mxid: string | null; phones: string[] } | null;
  loginId?: string;
}) {
  const client = {
    joinRoom: vi.fn(async () => {}),
    joinedMembers: vi.fn(async () => options.members),
    identify: vi.fn(async (_u: string, _n: string, _l: string, identifier: string) =>
      options.identify ? options.identify(identifier) : null,
    ),
  };
  const db = {
    loginOf: vi.fn<MatrixPortalDb["loginOf"]>(async () => ({
      userId: "u1",
      loginId: options.loginId ?? "5511900000001",
    })),
    save: vi.fn<MatrixPortalDb["save"]>(async () => {}),
    adopt: vi.fn<MatrixPortalDb["adopt"]>(async () => "adopted"),
  };
  return { client, db, portals: createMatrixPortals({ client: client as never, db }) };
}

describe("bridgeOfInviter", () => {
  it("knows the bridges by their bots and nothing else", () => {
    expect(bridgeOfInviter("@whatsappbot:althius.local")).toBe("whatsapp");
    expect(bridgeOfInviter("@linkedinbot:althius.local")).toBe("linkedin");
    expect(bridgeOfInviter("@someone:althius.local")).toBeNull();
  });
});

describe("a chat a bridge opened on its own", () => {
  it("joins it, keeps the person and the phone the bridge knows for them, and ties it", async () => {
    const { client, db, portals } = setup({
      members: [
        OWNER,
        "@whatsappbot:althius.local",
        "@whatsapp_lid-111:althius.local",
        "@whatsapp_lid-999:althius.local",
      ],
      identify: (identifier) =>
        identifier === "+5511900000001"
          ? { mxid: "@whatsapp_lid-111:althius.local", phones: [] }
          : identifier === "999@lid"
            ? { mxid: "@whatsapp_lid-999:althius.local", phones: ["+5511988887777"] }
            : null,
    });
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@whatsappbot:althius.local" });
    expect(client.joinRoom).toHaveBeenCalledWith("u1", "!r");
    // The owner's own number is no other person.
    expect(db.save).toHaveBeenCalledWith({
      roomId: "!r",
      userId: "u1",
      channel: "whatsapp",
      personMxid: "@whatsapp_lid-999:althius.local",
      phone: "+5511988887777",
    });
    expect(db.adopt).toHaveBeenCalledWith("!r");
  });

  it("reads the phone from a WhatsApp user named by its number", async () => {
    const { db, portals } = setup({
      members: [OWNER, "@whatsappbot:althius.local", "@whatsapp_5511988887777:althius.local"],
    });
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@whatsappbot:althius.local" });
    expect(db.save).toHaveBeenCalledWith(expect.objectContaining({ phone: "+5511988887777" }));
  });

  it("keeps a LinkedIn chat with the person but no phone", async () => {
    const { db, portals } = setup({
      loginId: "ACoAAOwner",
      members: [OWNER, "@linkedinbot:althius.local", "@linkedin_ACoAAPerson:althius.local"],
    });
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@linkedinbot:althius.local" });
    expect(db.save).toHaveBeenCalledWith({
      roomId: "!r",
      userId: "u1",
      channel: "linkedin",
      personMxid: "@linkedin_ACoAAPerson:althius.local",
      phone: null,
    });
  });

  it("does not guess the person when more than one is in the chat", async () => {
    const { db, portals } = setup({
      members: [
        OWNER,
        "@whatsapp_5511911111111:althius.local",
        "@whatsapp_5511922222222:althius.local",
      ],
    });
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@whatsappbot:althius.local" });
    expect(db.save).toHaveBeenCalledWith(
      expect.objectContaining({ personMxid: null, phone: null }),
    );
  });

  it("ignores an invitation from anything but a bridge, or for someone without a login there", async () => {
    const { client, db, portals } = setup({ members: [] });
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@stranger:althius.local" });
    db.loginOf.mockResolvedValueOnce(null);
    await portals.invited({ roomId: "!r", userMxid: OWNER, inviter: "@whatsappbot:althius.local" });
    expect(client.joinRoom).not.toHaveBeenCalled();
  });
});

describe("joinPendingPortals", () => {
  it("goes through the invitations each person has waiting", async () => {
    const { portals } = setup({ members: [] });
    const invited = vi.spyOn(portals, "invited").mockResolvedValue();
    const client = {
      pendingDirectInvites: vi.fn(async (userId: string) =>
        userId === "u1" ? [{ roomId: "!a", inviter: "@whatsappbot:althius.local" }] : [],
      ),
    };
    const seen = await joinPendingPortals({
      client,
      portals,
      users: async () => [
        { userId: "u1", userMxid: OWNER },
        { userId: "u2", userMxid: "@althius_u2:althius.local" },
      ],
    });
    expect(seen).toBe(1);
    expect(invited).toHaveBeenCalledWith({
      roomId: "!a",
      userMxid: OWNER,
      inviter: "@whatsappbot:althius.local",
    });
  });
});
