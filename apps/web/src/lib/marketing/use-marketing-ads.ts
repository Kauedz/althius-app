import type {
  AdOverviewOutput,
  ListAdOverviewInput,
  MarketingAdPlatform,
  SyncAdsInput,
  SyncAdsOutput,
} from "@althius/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { type ComposioApp, connectComposioApp } from "../sequences/mailbox";

const AD_PROVIDER_MAP: Record<MarketingAdPlatform, { toolkit: string; label: string }> = {
  meta_ads: { toolkit: "facebook", label: "Meta Ads" },
  google_ads: { toolkit: "googleads", label: "Google Ads" },
  linkedin_ads: { toolkit: "linkedin_ads", label: "LinkedIn Ads" },
};

export function useMarketingAds(options: ListAdOverviewInput & { enabled: boolean }): {
  overview: AdOverviewOutput | undefined;
  loading: boolean;
  error: boolean;
  syncing: boolean;
  syncError: string | null;
  selectAccount(id: string, selected: boolean): Promise<void>;
  syncNow(input?: SyncAdsInput): Promise<SyncAdsOutput>;
  connectPlatform(
    platform: MarketingAdPlatform,
    signal: AbortSignal,
  ): Promise<"connected" | "pending" | "aborted">;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const input: ListAdOverviewInput = {
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.adAccountId ? { adAccountId: options.adAccountId } : {}),
    ...(options.from ? { from: options.from } : {}),
    ...(options.to ? { to: options.to } : {}),
    ...(options.includeToday ? { includeToday: true } : {}),
  };

  const query = useQuery({
    ...queries.marketing.ads.overview.queryOptions({ input }),
    enabled: options.enabled,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.marketing.ads.overview.key() }),
      queryClient.invalidateQueries({ queryKey: queries.marketing.ads.accounts.list.key() }),
      queryClient.invalidateQueries({ queryKey: queries.marketing.status.key() }),
    ]);
  };

  const selectMut = useMutation({
    mutationFn: ({ id, selected }: { id: string; selected: boolean }) =>
      rpc.marketing.ads.accounts.select({ id, selected }),
    onSuccess: invalidate,
  });

  const syncMut = useMutation({
    mutationFn: (payload?: SyncAdsInput) => rpc.marketing.ads.sync(payload),
    onSuccess: invalidate,
  });

  return {
    overview: query.data,
    loading: options.enabled && query.isPending,
    error: query.isError,
    syncing: syncMut.isPending,
    syncError: syncMut.error instanceof Error ? syncMut.error.message : null,
    async selectAccount(id, selected) {
      await selectMut.mutateAsync({ id, selected });
    },
    syncNow: (payload) => syncMut.mutateAsync(payload),
    async connectPlatform(platform, signal) {
      const target = AD_PROVIDER_MAP[platform];
      const app: ComposioApp = {
        connectorId: "composio",
        provider: target.toolkit,
        displayName: target.label,
      };
      const outcome = await connectComposioApp(
        {
          begin: (req) => rpc.connections.begin(req),
          complete: (req) => rpc.connections.complete(req),
          list: () => rpc.connections.list(),
          openUrl: (url) =>
            window.open(url, `althius-${target.toolkit}-connect`, "popup,width=560,height=720"),
        },
        app,
        signal,
      );
      if (outcome === "connected") {
        await invalidate();
      }
      return outcome;
    },
  };
}
