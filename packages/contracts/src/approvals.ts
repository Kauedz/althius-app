import * as z from "zod";
import { MessageBlock } from "./events.js";
import { ProspectReplyDraftSchema } from "./funnel-triggers.js";
import { Id } from "./ids.js";
import { ContentPostSchema } from "./marketing.js";
import { SequenceSchema } from "./sequences.js";

/** One approval a bot is waiting on, from any chat: the card as the chat shows it, and where to answer it. */
export const PendingApprovalSchema = z.object({
  runId: Id,
  messageId: Id,
  botId: Id,
  botName: z.string(),
  /** Set when the card is in a group chat: the answer goes to the group, not to the bot's own chat. */
  groupId: Id.nullable(),
  /** Linked account when the waiting approval came from an account-scoped workflow or trigger. */
  accountId: Id.nullable().optional(),
  createdAt: z.string(),
  block: MessageBlock,
});
export type PendingApproval = z.infer<typeof PendingApprovalSchema>;

export const ChatApprovalItemSchema = z.object({
  kind: z.literal("chat"),
  approval: PendingApprovalSchema,
});
export type ChatApprovalItem = z.infer<typeof ChatApprovalItemSchema>;

export const SequenceProposalItemSchema = z.object({
  kind: z.literal("sequence"),
  sequence: SequenceSchema,
});
export type SequenceProposalItem = z.infer<typeof SequenceProposalItemSchema>;

export const PostProposalItemSchema = z.object({
  kind: z.literal("post"),
  post: ContentPostSchema,
});
export type PostProposalItem = z.infer<typeof PostProposalItemSchema>;

export const ProspectDraftApprovalItemSchema = z.object({
  kind: z.literal("prospect_draft"),
  draft: ProspectReplyDraftSchema,
});
export type ProspectDraftApprovalItem = z.infer<typeof ProspectDraftApprovalItemSchema>;

export const ApprovalQueueItemSchema = z.discriminatedUnion("kind", [
  ChatApprovalItemSchema,
  SequenceProposalItemSchema,
  PostProposalItemSchema,
  ProspectDraftApprovalItemSchema,
]);
export type ApprovalQueueItem = z.infer<typeof ApprovalQueueItemSchema>;
