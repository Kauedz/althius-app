import type {
  ConnectMarketingChannelInput,
  ContentPost,
  CreateContentPostInput,
  MarketingChannel,
  MarketingPostPlatform,
  MarketingStatusOutput,
  UpdateContentPostInput,
} from "@althius/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { type ComposioApp, connectComposioApp } from "../sequences/mailbox";

export function useMarketingStatus(enabled: boolean): {
  status: MarketingStatusOutput | undefined;
  loading: boolean;
  error: boolean;
} {
  const queries = useSpaceQueries();
  const query = useQuery({
    ...queries.marketing.status.queryOptions(),
    enabled,
  });
  return {
    status: query.data,
    loading: enabled && query.isPending,
    error: query.isError,
  };
}

export function useMarketingChannels(enabled: boolean): {
  channels: MarketingChannel[];
  loading: boolean;
  error: boolean;
  connectWithComposio(input: {
    platform: MarketingPostPlatform;
    accountLabel: string;
    externalAccountId?: string;
    signal: AbortSignal;
  }): Promise<"connected" | "pending" | "aborted">;
  connectManual(input: ConnectMarketingChannelInput): Promise<MarketingChannel>;
  disconnect(id: string): Promise<MarketingChannel>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery({
    ...queries.marketing.channels.list.queryOptions(),
    enabled,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.marketing.channels.list.key() }),
      queryClient.invalidateQueries({ queryKey: queries.marketing.status.key() }),
    ]);
  };

  const connectMut = useMutation({
    mutationFn: (input: ConnectMarketingChannelInput) => rpc.marketing.channels.connect(input),
    onSuccess: invalidate,
  });

  const disconnectMut = useMutation({
    mutationFn: (id: string) => rpc.marketing.channels.disconnect({ id }),
    onSuccess: invalidate,
  });

  return {
    channels: query.data ?? [],
    loading: enabled && query.isPending,
    error: query.isError,
    async connectWithComposio({ platform, accountLabel, externalAccountId, signal }) {
      const app: ComposioApp = {
        connectorId: "composio",
        provider: platform,
        displayName: platform === "instagram" ? "Instagram" : "LinkedIn",
      };
      const result = await connectComposioApp(
        {
          begin: (input) => rpc.connections.begin(input),
          complete: (input) => rpc.connections.complete(input),
          list: () => rpc.connections.list(),
          openUrl: (url) =>
            window.open(url, `althius-${platform}-connect`, "popup,width=560,height=720"),
        },
        app,
        signal,
      );
      if (result === "connected") {
        const connections = await rpc.connections.list();
        const active = connections.find(
          (item) =>
            item.connectorId === "composio" &&
            item.provider === platform &&
            item.status === "connected",
        );
        await connectMut.mutateAsync({
          platform,
          accountLabel,
          ...(externalAccountId ? { externalAccountId } : {}),
          ...(active?.id ? { connectionId: active.id } : {}),
        });
      }
      return result;
    },
    connectManual: (input) => connectMut.mutateAsync(input),
    disconnect: (id) => disconnectMut.mutateAsync(id),
  };
}

export function useMarketingPosts(options: {
  enabled: boolean;
  platform?: MarketingPostPlatform;
  from?: string;
  to?: string;
}) {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const input = {
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.from ? { from: options.from } : {}),
    ...(options.to ? { to: options.to } : {}),
    limit: 200,
  };
  const query = useQuery({
    ...queries.marketing.posts.list.queryOptions({ input }),
    enabled: options.enabled,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: queries.marketing.posts.list.key() });
  };

  const createMut = useMutation({
    mutationFn: (payload: CreateContentPostInput) => rpc.marketing.posts.create(payload),
    onSuccess: invalidate,
  });
  const updateMut = useMutation({
    mutationFn: (payload: UpdateContentPostInput) => rpc.marketing.posts.update(payload),
    onSuccess: invalidate,
  });
  const listKey = queries.marketing.posts.list.queryKey({ input });
  /** Optimistic edit of the cached list; returns the snapshot to roll back to if the server refuses. */
  const patchList = async (change: (posts: ContentPost[]) => ContentPost[]) => {
    await queryClient.cancelQueries({ queryKey: queries.marketing.posts.list.key() });
    const previous = queryClient.getQueryData<ContentPost[]>(listKey);
    if (previous) queryClient.setQueryData<ContentPost[]>(listKey, change(previous));
    return { previous };
  };
  const rollback = (_error: unknown, _vars: unknown, context?: { previous?: ContentPost[] }) => {
    if (context?.previous) queryClient.setQueryData(listKey, context.previous);
  };
  const setStatus = (id: string, status: ContentPost["status"]) => (posts: ContentPost[]) =>
    posts.map((post) => (post.id === id ? { ...post, status } : post));
  const approveMut = useMutation({
    mutationFn: (id: string) => rpc.marketing.posts.approve({ id }),
    onMutate: (id) => patchList(setStatus(id, "approved")),
    onError: rollback,
    onSettled: invalidate,
  });
  const rejectMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      rpc.marketing.posts.reject({ id, reason }),
    onMutate: ({ id }) => patchList(setStatus(id, "rejected")),
    onError: rollback,
    onSettled: invalidate,
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => rpc.marketing.posts.remove({ id }),
    onMutate: (id) => patchList((posts) => posts.filter((post) => post.id !== id)),
    onError: rollback,
    onSettled: invalidate,
  });
  const scheduleMut = useMutation({
    mutationFn: ({ id, scheduledAt }: { id: string; scheduledAt: string | null }) =>
      rpc.marketing.posts.schedule({ id, scheduledAt }),
    onSuccess: invalidate,
  });
  const duplicateMut = useMutation({
    mutationFn: ({
      id,
      platform,
      scheduledAt,
    }: {
      id: string;
      platform?: MarketingPostPlatform;
      scheduledAt?: string | null;
    }) => rpc.marketing.posts.duplicate({ id, platform, scheduledAt }),
    onSuccess: invalidate,
  });
  const verifyMut = useMutation({
    mutationFn: (id: string) => rpc.marketing.posts.verify({ id }),
    onSuccess: invalidate,
  });

  return {
    posts: (query.data ?? []) as ContentPost[],
    loading: options.enabled && query.isPending,
    error: query.isError,
    createPost: (payload: CreateContentPostInput) => createMut.mutateAsync(payload),
    updatePost: (payload: UpdateContentPostInput) => updateMut.mutateAsync(payload),
    approvePost: (id: string) => approveMut.mutateAsync(id),
    rejectPost: (id: string, reason?: string) => rejectMut.mutateAsync({ id, reason }),
    schedulePost: (id: string, scheduledAt: string | null) =>
      scheduleMut.mutateAsync({ id, scheduledAt }),
    duplicatePost: (
      id: string,
      opts?: { platform?: MarketingPostPlatform; scheduledAt?: string | null },
    ) => duplicateMut.mutateAsync({ id, ...opts }),
    verifyPost: (id: string) => verifyMut.mutateAsync(id),
    deletePost: (id: string) => deleteMut.mutateAsync(id),
    busy:
      createMut.isPending ||
      updateMut.isPending ||
      approveMut.isPending ||
      rejectMut.isPending ||
      scheduleMut.isPending ||
      duplicateMut.isPending ||
      verifyMut.isPending ||
      deleteMut.isPending,
  };
}
