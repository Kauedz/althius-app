import type { ListSequencesInput, Sequence } from "@rakazo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export type SequenceAction = "approve" | "reject" | "pause" | "resume" | "end";

/** How often the lists look again: a bot may propose a sequence while a page is open. */
const REFRESH_MS = 10_000;

/** The sequences of the workspace, or of one account or status, and the person's decisions on them. */
export function useSequences(filter: ListSequencesInput = {}): {
  sequences: Sequence[];
  loading: boolean;
  error: boolean;
  act(action: SequenceAction, id: string): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery({
    ...queries.sequences.list.queryOptions({ input: filter }),
    refetchInterval: REFRESH_MS,
  });
  return {
    sequences: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    async act(action, id) {
      await rpc.sequences[action]({ id });
      await queryClient.invalidateQueries({ queryKey: queries.sequences.list.key() });
    },
  };
}
