// A bridge opens a one-to-one chat for an Althius user on its own when the other person writes first, or accepts a
// LinkedIn invitation. Althius joins those chats, so their messages reach it, and ties each one to the contact it is
// with when the contact can be told. Groups are not joined: they are no conversation with one contact.
import type { PrismaClient } from "@althius/db";
import { adoptMatrixPortal, saveMatrixPortal } from "@althius/db";
import type { MatrixClient } from "./client.js";

const BRIDGE_BOTS: Record<string, "whatsapp" | "linkedin"> = {
  whatsappbot: "whatsapp",
  linkedinbot: "linkedin",
};

/** The network of the bridge whose bot sent an invitation, like `@whatsappbot:server`. */
export function bridgeOfInviter(inviter: string): "whatsapp" | "linkedin" | null {
  const localpart = /^@([^:]+):/.exec(inviter)?.[1];
  return (localpart && BRIDGE_BOTS[localpart]) || null;
}

export interface MatrixPortalDb {
  /** The Althius user behind a Matrix id with a login on the network, and that login. */
  loginOf(
    userMxid: string,
    network: "whatsapp" | "linkedin",
  ): Promise<{ userId: string; loginId: string } | null>;
  save(portal: {
    roomId: string;
    userId: string;
    channel: "whatsapp" | "linkedin";
    personMxid: string | null;
    phone: string | null;
  }): Promise<void>;
  /** Ties a kept chat to its contact; `"unknown"` while the contact cannot be told. */
  adopt(roomId: string): Promise<"adopted" | "unknown">;
}

const ghostId = (mxid: string, network: string) =>
  new RegExp(`^@${network}_([^:]+):`, "i").exec(mxid)?.[1] ?? null;

/**
 * The other person of a one-to-one chat: the bridge's users in it, less the account owner's own (a WhatsApp number or
 * LinkedIn profile the owner writes from on their phone). Null when it is not exactly one.
 */
async function personOf(
  client: Pick<MatrixClient, "joinedMembers" | "identify">,
  input: { userId: string; network: "whatsapp" | "linkedin"; loginId: string; roomId: string },
): Promise<string | null> {
  const members = await client.joinedMembers(input.userId, input.roomId);
  const own = new Set([input.loginId.toLowerCase(), input.loginId.replace(/\D/g, "")]);
  if (input.network === "whatsapp") {
    // The owner's own number shows in a chat under its WhatsApp id, which the bridge tells for the number.
    const self = await client
      .identify(input.userId, "whatsapp", input.loginId, `+${input.loginId.replace(/\D/g, "")}`)
      .catch(() => null);
    const selfId = self?.mxid ? ghostId(self.mxid, "whatsapp") : null;
    if (selfId) own.add(selfId.toLowerCase());
  }
  const people = members.filter((member) => {
    const id = ghostId(member, input.network);
    return id !== null && !own.has(id.toLowerCase()) && !/bot$/i.test(id);
  });
  return people.length === 1 ? (people[0] ?? null) : null;
}

/** The phone of a WhatsApp user: in their id when it is a number, or as the bridge knows it. */
async function phoneOf(
  client: Pick<MatrixClient, "identify">,
  input: { userId: string; loginId: string; personMxid: string },
): Promise<string | null> {
  const id = ghostId(input.personMxid, "whatsapp");
  if (!id) return null;
  if (/^\d{8,15}$/.test(id)) return `+${id}`;
  const lid = /^lid-(\d+)$/.exec(id)?.[1];
  if (!lid) return null;
  const known = await client
    .identify(input.userId, "whatsapp", input.loginId, `${lid}@lid`)
    .catch(() => null);
  return known?.phones[0] ?? null;
}

export function createMatrixPortals(deps: {
  client: Pick<MatrixClient, "joinRoom" | "joinedMembers" | "identify">;
  db: MatrixPortalDb;
}) {
  return {
    /**
     * A bridge invited an Althius user to a one-to-one chat: join it, keep who is on the other side, and tie it to the
     * contact when that can be told now.
     */
    async invited(invite: { roomId: string; userMxid: string; inviter: string }): Promise<void> {
      const network = bridgeOfInviter(invite.inviter);
      if (!network) return;
      const login = await deps.db.loginOf(invite.userMxid, network);
      if (!login) return;
      await deps.client.joinRoom(login.userId, invite.roomId);
      const personMxid = await personOf(deps.client, {
        userId: login.userId,
        network,
        loginId: login.loginId,
        roomId: invite.roomId,
      });
      const phone =
        network === "whatsapp" && personMxid
          ? await phoneOf(deps.client, { userId: login.userId, loginId: login.loginId, personMxid })
          : null;
      await deps.db.save({
        roomId: invite.roomId,
        userId: login.userId,
        channel: network,
        personMxid,
        phone,
      });
      await deps.db.adopt(invite.roomId);
    },
    /** A message came in a chat not tied to a contact: tie it now if the contact can be told. */
    adopt: (roomId: string) => deps.db.adopt(roomId),
  };
}

/** The portal store on the database: logins from the sender accounts, chats kept in `matrix_portals`. */
export function prismaMatrixPortalDb(
  prisma: Parameters<typeof adoptMatrixPortal>[0] & Pick<PrismaClient, "senderAccount">,
  client: Pick<MatrixClient, "userMxid">,
): MatrixPortalDb {
  return {
    async loginOf(userMxid, network) {
      const accounts = await prisma.senderAccount.findMany({
        where: {
          channel: network,
          matrixLoginId: { not: null },
          status: { in: ["connected", "attention"] },
        },
        orderBy: { updatedAt: "desc" },
        select: { userId: true, matrixLoginId: true },
      });
      const found = accounts.find((account) => client.userMxid(account.userId) === userMxid);
      return found?.matrixLoginId ? { userId: found.userId, loginId: found.matrixLoginId } : null;
    },
    save: (portal) => saveMatrixPortal(prisma, portal),
    adopt: (roomId) => adoptMatrixPortal(prisma, roomId),
  };
}

/**
 * Joins the one-to-one chats the bridges invited a person to while Althius was not listening (before this was done,
 * or while it was down). Joining twice is harmless, so any instance may run it. Returns how many were looked at.
 */
export async function joinPendingPortals(deps: {
  client: Pick<MatrixClient, "pendingDirectInvites">;
  portals: ReturnType<typeof createMatrixPortals>;
  users: () => Promise<Array<{ userId: string; userMxid: string }>>;
}): Promise<number> {
  let seen = 0;
  for (const user of await deps.users()) {
    const invites = await deps.client.pendingDirectInvites(user.userId).catch(() => []);
    for (const invite of invites) {
      seen += 1;
      await deps.portals
        .invited({ roomId: invite.roomId, userMxid: user.userMxid, inviter: invite.inviter })
        .catch(() => undefined);
    }
  }
  return seen;
}
