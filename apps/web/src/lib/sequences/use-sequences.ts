import type {
  Account,
  AnswerSequenceInput,
  Contact,
  CreateSequenceInput,
  ListSequencesInput,
  Sequence,
  UpdateSequenceInput,
} from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export type SequenceAction = "approve" | "reject" | "pause" | "resume" | "end" | "delete";

/** How often the lists look again: a bot may propose a sequence while a page is open. */
const REFRESH_MS = 10_000;

/** The sequences of the workspace, or of one account or status, and the person's decisions on them. */
export function useSequences(filter: ListSequencesInput = {}): {
  sequences: Sequence[];
  loading: boolean;
  error: boolean;
  act(action: SequenceAction, id: string): Promise<void>;
  edit(id: string, input: Omit<UpdateSequenceInput, "id">): Promise<void>;
  markSent(id: string, stepId: string): Promise<void>;
  /** Clears a delivery failure on a pending step so it gets rescheduled and retried. */
  retryStep(id: string, stepId: string): Promise<void>;
  /** Says how a question of the tree turned out; the steps of the other answer are left out. */
  answer(input: AnswerSequenceInput): Promise<void>;
  create(input: CreateSequenceInput): Promise<Sequence>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery<Sequence[]>({
    ...(queries.sequences?.list
      ? queries.sequences.list.queryOptions({ input: filter })
      : {
          queryKey: ["sequences", "list", filter] as const,
          queryFn: async () => [] as Sequence[],
        }),
    enabled: typeof rpc.sequences?.list === "function",
    refetchInterval: REFRESH_MS,
  });
  const reload = () =>
    queries.sequences?.list
      ? queryClient.invalidateQueries({ queryKey: queries.sequences.list.key() })
      : Promise.resolve();
  return {
    sequences: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    // A decision or an edit that fails may be because someone else decided first, so the list is read again either way.
    async act(action, id) {
      try {
        await rpc.sequences[action]({ id });
      } finally {
        await reload();
      }
    },
    async edit(id, input) {
      try {
        await rpc.sequences.update({ id, ...input });
      } finally {
        await reload();
      }
    },
    async markSent(id, stepId) {
      try {
        await rpc.sequences.markStepSent({ id, stepId });
      } finally {
        await reload();
      }
    },
    async retryStep(id, stepId) {
      try {
        await rpc.sequences.retryStep({ id, stepId });
      } finally {
        await reload();
      }
    },
    async answer(input) {
      try {
        await rpc.sequences.answer(input);
      } finally {
        await reload();
      }
    },
    async create(input) {
      const created = await rpc.sequences.create(input);
      await reload();
      return created;
    },
  };
}

/** The accounts a sequence can be made for: the workspace's, excluding accounts assigned to another user. */
export function useAccountChoices(): { id: string; name: string; reachable: boolean }[] {
  const queries = useSpaceQueries();
  const query = useQuery(queries.accounts.list.queryOptions({ input: {} }));
  const me = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => null },
  );
  const currentUserId = me.data?.userId;
  return (
    (query.data ?? [])
      .filter((a) => !a.assignedUserId || !currentUserId || a.assignedUserId === currentUserId)
      // An older server does not say who can be reached: then every account may be.
      .map(({ id, name, reachableContactCount }) => ({
        id,
        name,
        reachable: (reachableContactCount ?? 1) > 0,
      }))
  );
}

/** The account a sequence is for, with its segment, and the people it can go to. */
export function useSequenceContext(accountId: string | undefined): {
  account: Account | undefined;
  contacts: Contact[];
} {
  const queries = useSpaceQueries();
  const accounts = useQuery(queries.accounts.list.queryOptions({ input: {} }));
  const contacts = useQuery({
    ...queries.contacts.list.queryOptions({ input: { accountId: accountId ?? "" } }),
    enabled: Boolean(accountId),
  });
  return {
    account: accounts.data?.find((account) => account.id === accountId),
    contacts: contacts.data ?? [],
  };
}
