import type {
  ApprovalQueueItem,
  ApproveProspectDraftInput,
  ContentPost,
  PendingApproval,
  ProspectReplyDraft,
  RejectProspectDraftInput,
  Sequence,
  UpdateProspectDraftInput,
} from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { useSequences } from "../sequences/use-sequences";

/** How often the list looks again: a bot may start waiting while any page is open. */
const REFRESH_MS = 10_000;

/** The chat route of an approval: the bot's own chat, or the group's. */
export function approvalChatPath(approval: Pick<PendingApproval, "botId" | "groupId">): string {
  return approval.groupId
    ? `/app/g/${encodeURIComponent(approval.groupId)}`
    : `/app/${encodeURIComponent(approval.botId)}`;
}

/** What the bots wait on the person to allow, from every chat, and the answer that sets one going. */
export function usePendingApprovals({ enabled = true }: { enabled?: boolean } = {}): {
  approvals: PendingApproval[];
  loading: boolean;
  error: boolean;
  answer(approval: PendingApproval, answer: string): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery<PendingApproval[]>({
    ...(queries.approvals?.list
      ? queries.approvals.list.queryOptions()
      : {
          queryKey: ["approvals", "list"] as const,
          queryFn: async () => [] as PendingApproval[],
        }),
    enabled: enabled && typeof rpc.approvals?.list === "function",
    refetchInterval: enabled ? REFRESH_MS : false,
  });
  return {
    approvals: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    async answer(approval, answer) {
      try {
        await rpc.threads.answer({
          ...(approval.groupId ? { groupId: approval.groupId } : { botId: approval.botId }),
          runId: approval.runId,
          messageId: approval.messageId,
          answer,
        });
      } finally {
        // Someone else may have answered first, so the list is read again either way.
        if (queries.approvals?.list) {
          await queryClient.invalidateQueries({ queryKey: queries.approvals.list.key() });
        }
      }
    },
  };
}

/** Bot-drafted replies to prospects waiting in the Approvals queue, with edit/approve/reject actions. */
export function usePendingProspectDrafts({ enabled = true }: { enabled?: boolean } = {}): {
  drafts: ProspectReplyDraft[];
  loading: boolean;
  error: boolean;
  update(input: UpdateProspectDraftInput): Promise<ProspectReplyDraft>;
  approve(input: ApproveProspectDraftInput): Promise<ProspectReplyDraft>;
  reject(input: RejectProspectDraftInput): Promise<ProspectReplyDraft>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const hasApi = typeof rpc.approvals?.prospectDrafts?.list === "function";
  const query = useQuery<ProspectReplyDraft[]>({
    ...(queries.approvals?.prospectDrafts?.list
      ? queries.approvals.prospectDrafts.list.queryOptions({ input: { status: "pending" } })
      : {
          queryKey: ["approvals", "prospectDrafts", "pending"] as const,
          queryFn: async () => [] as ProspectReplyDraft[],
        }),
    enabled: enabled && hasApi,
    refetchInterval: enabled && hasApi ? REFRESH_MS : false,
  });

  const refresh = async () => {
    if (queries.approvals?.prospectDrafts?.list) {
      await queryClient.invalidateQueries({
        queryKey: queries.approvals.prospectDrafts.list.key(),
      });
    }
  };

  return {
    drafts: hasApi ? (query.data ?? []) : [],
    loading: hasApi ? query.isPending : false,
    error: hasApi ? query.isError : false,
    async update(input) {
      try {
        return await rpc.approvals.prospectDrafts.update(input);
      } finally {
        await refresh();
      }
    },
    async approve(input) {
      try {
        return await rpc.approvals.prospectDrafts.approve(input);
      } finally {
        await refresh();
      }
    },
    async reject(input) {
      try {
        return await rpc.approvals.prospectDrafts.reject(input);
      } finally {
        await refresh();
      }
    },
  };
}

/** How many things wait on the person on the Approvals page: chats, prospect drafts, sequences, and proposed posts. */
export function useWaitingApprovals(proposedPostsCount = 0): number {
  const { approvals } = usePendingApprovals();
  const { drafts } = usePendingProspectDrafts();
  const { sequences } = useSequences({ status: "proposed" });
  return approvals.length + drafts.length + sequences.length + proposedPostsCount;
}

/** Combines chat asks, prospect message drafts, proposed sequences, and proposed posts into one typed approval queue. */
export function buildApprovalQueue(input: {
  approvals: readonly PendingApproval[];
  prospectDrafts?: readonly ProspectReplyDraft[];
  sequences: readonly Sequence[];
  posts?: readonly ContentPost[];
}): ApprovalQueueItem[] {
  return [
    ...(input.prospectDrafts ?? []).map((draft) => ({ kind: "prospect_draft" as const, draft })),
    ...input.approvals.map((approval) => ({ kind: "chat" as const, approval })),
    ...input.sequences.map((sequence) => ({ kind: "sequence" as const, sequence })),
    ...(input.posts ?? []).map((post) => ({ kind: "post" as const, post })),
  ];
}
