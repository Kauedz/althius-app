import type {
  InstagramEngagementSummary,
  InstagramUnmatchedHandle,
  RunInstagramEngagementInput,
  RunInstagramEngagementOutput,
} from "@althius/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export function useMarketingEngagement(enabled: boolean): {
  summary: InstagramEngagementSummary | undefined;
  unmatched: InstagramUnmatchedHandle[];
  loading: boolean;
  error: boolean;
  running: boolean;
  lastRun: RunInstagramEngagementOutput | null;
  runCollect(input?: RunInstagramEngagementInput): Promise<RunInstagramEngagementOutput>;
  forgetHandle(handle: string): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const summaryQuery = useQuery({
    ...queries.marketing.engagement.summary.queryOptions(),
    enabled,
  });
  const unmatchedQuery = useQuery({
    ...queries.marketing.engagement.unmatched.list.queryOptions(),
    enabled,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.marketing.engagement.summary.key() }),
      queryClient.invalidateQueries({
        queryKey: queries.marketing.engagement.unmatched.list.key(),
      }),
    ]);
  };

  const runMut = useMutation({
    mutationFn: (payload?: RunInstagramEngagementInput) => rpc.marketing.engagement.run(payload),
    onSuccess: invalidate,
  });

  const forgetMut = useMutation({
    mutationFn: (handle: string) => rpc.marketing.engagement.forget({ handle }),
    onSuccess: invalidate,
  });

  return {
    summary: summaryQuery.data,
    unmatched: unmatchedQuery.data ?? [],
    loading: enabled && (summaryQuery.isPending || unmatchedQuery.isPending),
    error: summaryQuery.isError || unmatchedQuery.isError,
    running: runMut.isPending,
    lastRun: runMut.data ?? null,
    runCollect: (payload) => runMut.mutateAsync(payload),
    async forgetHandle(handle) {
      await forgetMut.mutateAsync(handle);
    },
  };
}
