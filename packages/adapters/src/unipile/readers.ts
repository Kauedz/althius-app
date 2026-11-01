// Readers of what Unipile returns for chats and profiles. Field names come from the schemas (contract.ts); the
// decision (connected or not, which ids count) is made here.
import { readResponse } from "./common.js";
import { v2 } from "./contract.js";
import { UnipileUnreadableResponse } from "./errors.js";

export interface LinkedInProfile {
  /** The native id Unipile uses for the profile. */
  providerId: string;
  /** True for a first-degree connection, false for anyone else, null when the answer does not say. */
  firstDegree: boolean | null;
}

export interface ChatSent {
  chat_id: string | null;
  message_id: string | null;
}

// unconfirmed: the migration guide says `users_ids` (an identity or a list); an example of the send guide shows
// `user_ids`. If Unipile refuses the field, change it in contract.ts and in the bridge.
export const START_CHAT_USERS_FIELD = "users_ids";

// unconfirmed: where Unipile v2 says the network distance (1st degree = connection); the native profile id and the
// possible names are in contract.ts (resolveProfile).
const LINKEDIN_DISTANCE_FIELDS = [
  "network_distance",
  "distance",
  "connection_degree",
  "relation",
] as const;

function parseFirstDegree(raw: unknown): boolean | null {
  if (typeof raw === "number") return raw === 1;
  if (typeof raw === "boolean") return raw;
  if (typeof raw !== "string") return null;
  const value = raw.trim().toUpperCase();
  if (!value) return null;
  if (/^(FIRST|1ST|1|DISTANCE_1|FIRST_DEGREE|CONNECTED|CONNECTION)$/.test(value)) return true;
  if (
    /^(SECOND|2ND|2|3|3RD|THIRD|DISTANCE_2|DISTANCE_3|SECOND_DEGREE|THIRD_DEGREE|OUT_OF_NETWORK|NOT_CONNECTED|NONE)$/.test(
      value,
    )
  ) {
    return false;
  }
  return null;
}

/** The profile Unipile returned: the native id and whether it is already a connection. Without an id, unreadable. */
export function readLinkedInProfile(data: unknown): LinkedInProfile {
  const object = readResponse(v2.resolveProfile.response, data) as Record<string, unknown> & {
    id?: string;
    provider_id?: string;
    user_id?: string;
  };
  const providerId = object.id ?? object.provider_id ?? object.user_id;
  if (!providerId) throw new UnipileUnreadableResponse();
  let firstDegree: boolean | null = null;
  for (const field of LINKEDIN_DISTANCE_FIELDS) {
    firstDegree = parseFirstDegree(object[field]);
    if (firstDegree !== null) break;
  }
  if (firstDegree === null && typeof object.is_connection === "boolean") {
    firstDegree = object.is_connection;
  }
  return { providerId, firstDegree };
}

/**
 * The ids of a send response. Without any the response is unreadable: the message probably went out, so it is
 * uncertain. unconfirmed: where Unipile puts the ids. `chat_id` and `message_id` always count; a lone `id` is the
 * chat's when opening one (knownChatId null) and the message's when continuing one.
 */
export function readChatSent(data: unknown, knownChatId: string | null = null): ChatSent {
  const sent = readResponse(v2.startChat.response, data);
  const chatId = sent.chat_id ?? knownChatId ?? sent.id;
  const messageId = sent.message_id ?? (knownChatId !== null ? sent.id : null);
  if (!chatId && !messageId) throw new UnipileUnreadableResponse();
  return { chat_id: chatId, message_id: messageId };
}
