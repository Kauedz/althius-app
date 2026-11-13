import * as z from "zod";
import { MessageBlock } from "./events.js";
import { Id } from "./ids.js";

/** One approval a bot is waiting on, from any chat: the card as the chat shows it, and where to answer it. */
export const PendingApprovalSchema = z.object({
  runId: Id,
  messageId: Id,
  botId: Id,
  botName: z.string(),
  /** Set when the card is in a group chat: the answer goes to the group, not to the bot's own chat. */
  groupId: Id.nullable(),
  createdAt: z.string(),
  block: MessageBlock,
});
export type PendingApproval = z.infer<typeof PendingApprovalSchema>;
