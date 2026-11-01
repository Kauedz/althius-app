// The Unipile v2 contract (https://api.unipile.com, prefix /v2/{account_id}/…): the request and the response of each
// operation we use. It comes from what the prototype's code already does; what the code only presumes is marked
// `unconfirmed:` and is checked on the first real send. Unconfirmed fields are optional: a read never depends on
// them alone.
import { z } from "zod";
import {
  acknowledgement,
  chatSentResponse,
  customHeaders,
  emailAddress,
  httpsUrl,
  isoDateTime,
  looseId,
  nonBlank,
  outgoingAttachment,
  profileDistanceFields,
  recordList,
} from "./common.js";

/** POST /v2/auth/link: a new link carries `providers`; a reconnection carries `account_id`. */
const createAuthLink = {
  request: z
    .object({
      expires_on: isoDateTime,
      redirect_uri: z.string().url(),
      state: nonBlank,
      providers: z.array(nonBlank).min(1).optional(),
      account_id: nonBlank.optional(),
    })
    .refine((value) => (value.providers === undefined) !== (value.account_id === undefined), {
      message: "providers (new connection) or account_id (reconnection), never both nor neither",
    }),
  // The link comes in `link` or inside `data`. https only.
  response: z.union([
    z.object({ link: httpsUrl }).transform((value) => ({ link: value.link })),
    z
      .object({ data: z.object({ link: httpsUrl }) })
      .transform((value) => ({ link: value.data.link })),
  ]),
};

/** GET /v2/accounts/?limit=100. unconfirmed: the shape of the list (nobody calls it yet). */
const listAccounts = {
  request: z.object({ limit: z.number().int().min(1).max(100).optional() }),
  response: z.object({
    data: z.array(
      z.object({
        id: nonBlank,
        provider: nonBlank,
        // unconfirmed: running | errored | disconnected.
        status: z.string().optional(),
        created_at: z.string().optional(),
      }),
    ),
    has_more: z.boolean().optional(),
  }),
};

/** DELETE /v2/accounts/{id}. A 404 (account already gone) is treated by the caller as success. */
const disconnectAccount = {
  request: z.object({ account_id: nonBlank }),
  response: acknowledgement,
};

/** POST /v2/{account_id}/emails/send. */
const sendEmail = {
  request: z.object({
    to: z.array(z.object({ email: emailAddress, display_name: z.string().optional() })).min(1),
    subject: z.string(),
    plain_text: z.string(),
    custom_headers: customHeaders.optional(),
    reply_to_message_id: nonBlank.optional(),
    attachments: z.array(outgoingAttachment).optional(),
  }),
  // `{"object":"EmailSent","id","message_id"}`. Without the `id` the e-mail probably went out: the answer is unreadable.
  response: z
    .object({ id: nonBlank, message_id: z.string().nullish().catch(undefined) })
    .transform((value) => ({ id: value.id, message_id: value.message_id ?? null })),
};

/**
 * POST /v2/{account_id}/chats/send.
 * unconfirmed: `users_ids` (the migration guide) or `user_ids` (an example of the send guide); if Unipile refuses
 * the field, change START_CHAT_USERS_FIELD in the readers. Check on the first real WhatsApp/LinkedIn send.
 * unconfirmed: the `attachments` field and the shape of each item.
 */
const startChat = {
  request: z.object({
    users_ids: z.array(nonBlank).min(1),
    text: nonBlank,
    attachments: z.array(outgoingAttachment).optional(),
  }),
  // unconfirmed: where the ids come. `chat_id` and `message_id` always count; `id` alone is the chat's when opening one.
  response: chatSentResponse,
};

/** POST /v2/{account_id}/chats/{chat_id}/messages/send. unconfirmed: `attachments`, as above. */
const sendChatMessage = {
  request: z.object({ text: nonBlank, attachments: z.array(outgoingAttachment).optional() }),
  // unconfirmed: `id` alone is the message's when continuing a chat.
  response: chatSentResponse,
};

/** POST /v2/{account_id}/users/me/relation-requests: an invitation; the note (`message`) is optional. */
const inviteLinkedIn = {
  request: z.object({ user_id: nonBlank, message: z.string().optional() }),
  // unconfirmed: the name of the invitation id field (id, invitation_id or relation_request_id).
  response: z
    .object({ id: looseId, invitation_id: looseId, relation_request_id: looseId })
    .refine(
      (value) =>
        [value.id, value.invitation_id, value.relation_request_id].some((id) => id !== undefined),
      { message: "no id" },
    )
    .transform((value) => ({
      id: (value.id ?? value.invitation_id ?? value.relation_request_id) as string,
    })),
};

/** GET /v2/{account_id}/users/{identifier}: a LinkedIn profile. */
const resolveProfile = {
  request: z.object({ account_id: nonBlank, identifier: nonBlank }),
  // unconfirmed: where v2 says the native profile id (id, provider_id or user_id) and the network distance
  // (network_distance, distance, connection_degree, relation or is_connection). Check on the first real send.
  response: z
    .object({ id: looseId, provider_id: looseId, user_id: looseId, ...profileDistanceFields })
    .passthrough()
    .refine(
      (value) => [value.id, value.provider_id, value.user_id].some((id) => id !== undefined),
      { message: "no profile id" },
    ),
};

/** GET /v2/{account_id}/chats/{chat_id}/messages?limit=N. unconfirmed: the list comes bare, or in items, messages or data. */
const listChatMessages = {
  request: z.object({
    account_id: nonBlank,
    chat_id: nonBlank,
    limit: z.number().int().min(1).max(100).optional(),
  }),
  response: z.union([
    recordList,
    z
      .object({
        items: recordList.optional(),
        messages: recordList.optional(),
        data: recordList.optional(),
      })
      .transform((value) => value.items ?? value.messages ?? value.data ?? []),
  ]),
};

export const v2 = {
  createAuthLink,
  listAccounts,
  disconnectAccount,
  sendEmail,
  startChat,
  sendChatMessage,
  inviteLinkedIn,
  resolveProfile,
  listChatMessages,
};
