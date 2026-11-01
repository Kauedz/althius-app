// The Unipile v2 operations the sending path uses, over the single client: the contract of each one is in
// contract.ts. The unconfirmed fields carry their warning there and in readers.ts.
import type { z } from "zod";
import type { UnipileClient } from "./client.js";
import { invitationNote, readResponse } from "./common.js";
import { v2 } from "./contract.js";
import { UnipileRequestError } from "./errors.js";
import type { ChatSent, LinkedInProfile } from "./readers.js";
import { readChatSent, readLinkedInProfile, START_CHAT_USERS_FIELD } from "./readers.js";

type CallOptions = { signal?: AbortSignal | undefined };

export type AccountState = "connected" | "attention" | "unknown";

export interface UnipileAccountSummary {
  id: string;
  provider: string;
  state: AccountState;
  createdAt: string | null;
}

export type AuthLinkRequest = {
  expiresAt: Date;
  /** Back to the origin the request left from: another origin loses the session and the chosen workspace. */
  redirectUrl: string;
  attemptId: string;
} & ({ providers: string[] } | { reconnectAccountId: string });

export interface UnipileBridge {
  sendEmail(
    accountId: string,
    email: z.input<typeof v2.sendEmail.request>,
    options?: CallOptions,
  ): Promise<{ id: string; message_id: string | null }>;
  startChat(
    accountId: string,
    input: {
      userId: string;
      text: string;
      attachments?: z.input<typeof v2.startChat.request>["attachments"];
    },
    options?: CallOptions,
  ): Promise<ChatSent>;
  sendChatMessage(
    accountId: string,
    chatId: string,
    text: string,
    options?: CallOptions,
  ): Promise<ChatSent>;
  sendInvitation(
    accountId: string,
    input: { userId: string; message?: string | undefined },
    options?: CallOptions,
  ): Promise<{ id: string }>;
  getLinkedInProfile(
    accountId: string,
    identifier: string,
    options?: CallOptions,
  ): Promise<LinkedInProfile>;
  createAuthLink(request: AuthLinkRequest, options?: CallOptions): Promise<{ url: string }>;
  disconnectAccount(
    accountId: string,
    options?: CallOptions,
  ): Promise<"disconnected" | "already_gone">;
  listAccounts(
    options?: CallOptions,
  ): Promise<{ accounts: UnipileAccountSummary[]; complete: boolean }>;
}

const account = (accountId: string) => `/v2/${encodeURIComponent(accountId)}`;

function accountState(status: string | undefined): AccountState {
  if (status === "running") return "connected";
  if (status === "errored" || status === "disconnected") return "attention";
  return "unknown";
}

export function createUnipileBridge(client: UnipileClient): UnipileBridge {
  return {
    async sendEmail(accountId, email, { signal } = {}) {
      // Without the `id` the e-mail probably went out: the answer is unreadable and the send is uncertain.
      return await client.json(
        `${account(accountId)}/emails/send`,
        { method: "POST", json: email, signal },
        v2.sendEmail.response,
      );
    },

    async startChat(accountId, { userId, text, attachments }, { signal } = {}) {
      return readChatSent(
        await client.json(`${account(accountId)}/chats/send`, {
          method: "POST",
          json: {
            [START_CHAT_USERS_FIELD]: [userId],
            text,
            ...(attachments?.length ? { attachments } : {}),
          },
          signal,
        }),
      );
    },

    async sendChatMessage(accountId, chatId, text, { signal } = {}) {
      return readChatSent(
        await client.json(
          `${account(accountId)}/chats/${encodeURIComponent(chatId)}/messages/send`,
          {
            method: "POST",
            json: { text },
            signal,
          },
        ),
        chatId,
      );
    },

    async sendInvitation(accountId, { userId, message }, { signal } = {}) {
      return await client.json(
        `${account(accountId)}/users/me/relation-requests`,
        { method: "POST", json: { user_id: userId, ...invitationNote(message) }, signal },
        v2.inviteLinkedIn.response,
      );
    },

    async getLinkedInProfile(accountId, identifier, { signal } = {}) {
      return readLinkedInProfile(
        await client.json(`${account(accountId)}/users/${encodeURIComponent(identifier)}`, {
          signal,
        }),
      );
    },

    async createAuthLink(request, { signal } = {}) {
      const data = await client.json("/v2/auth/link", {
        method: "POST",
        json: {
          expires_on: request.expiresAt.toISOString(),
          redirect_uri: request.redirectUrl,
          state: request.attemptId,
          ...("reconnectAccountId" in request
            ? { account_id: request.reconnectAccountId }
            : { providers: request.providers }),
        },
        signal,
      });
      return { url: readResponse(v2.createAuthLink.response, data).link };
    },

    async disconnectAccount(accountId, { signal } = {}) {
      try {
        await client.request(`/v2/accounts/${encodeURIComponent(accountId)}`, {
          method: "DELETE",
          signal,
        });
        return "disconnected";
      } catch (error) {
        // An account Unipile no longer has is disconnected.
        if (error instanceof UnipileRequestError && error.status === 404) return "already_gone";
        throw error;
      }
    },

    async listAccounts({ signal } = {}) {
      const data = await client.json(
        "/v2/accounts/",
        { query: { limit: 100 }, signal },
        v2.listAccounts.response,
      );
      return {
        accounts: data.data.map((item) => ({
          id: item.id,
          provider: item.provider,
          state: accountState(item.status),
          createdAt: item.created_at ?? null,
        })),
        complete: data.has_more !== true,
      };
    },
  };
}
