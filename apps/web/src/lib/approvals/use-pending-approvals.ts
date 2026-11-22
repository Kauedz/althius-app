import type { ApprovalQueueItem, ContentPost, PendingApproval, Sequence } from "@althius/contracts";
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

/** How many things wait on the person on the Approvals page: chats, sequences, and proposed posts. */
export function useWaitingApprovals(proposedPostsCount = 0): number {
  const { approvals } = usePendingApprovals();
  const { sequences } = useSequences({ status: "proposed" });
  return approvals.length + sequences.length + proposedPostsCount;
}

/** Combines chat asks, proposed sequences, and proposed posts into one typed approval queue. */
export function buildApprovalQueue(input: {
  approvals: readonly PendingApproval[];
  sequences: readonly Sequence[];
  posts?: readonly ContentPost[];
}): ApprovalQueueItem[] {
  return [
    ...input.approvals.map((approval) => ({ kind: "chat" as const, approval })),
    ...input.sequences.map((sequence) => ({ kind: "sequence" as const, sequence })),
    ...(input.posts ?? []).map((post) => ({ kind: "post" as const, post })),
  ];
}
