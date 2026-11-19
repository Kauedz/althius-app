import { Tabs, TabsList, TabsTrigger } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getMarketingFlags, subscribeMarketingFlags } from "../../lib/bootstrap";
import { MarketingCalendarTab } from "./calendar-tab";
import { MarketingCampaignsTab } from "./campaigns-tab";
import { MarketingEngagementTab } from "./engagement-tab";

export type MarketingTabId = "calendar" | "campaigns" | "engagement";

/**
 * Marketing module page. Only tabs backed by an enabled feature flag render;
 * disabled capabilities stay absent with no placeholder chrome.
 */
export function MarketingPage({ defaultTab }: { defaultTab?: MarketingTabId } = {}) {
  const { t } = useLingui();
  const flags = useSyncExternalStore(subscribeMarketingFlags, getMarketingFlags, getMarketingFlags);

  const enabledTabs: MarketingTabId[] = [
    ...(flags.marketingPostsEnabled ? (["calendar"] as const) : []),
    ...(flags.marketingAdsDashboardEnabled ? (["campaigns"] as const) : []),
    ...(flags.instagramEngagementEnabled ? (["engagement"] as const) : []),
  ];

  const [tab, setTab] = useState<MarketingTabId>(
    defaultTab && enabledTabs.includes(defaultTab) ? defaultTab : (enabledTabs[0] ?? "calendar"),
  );

  useEffect(() => {
    if (!enabledTabs.includes(tab) && enabledTabs[0]) {
      setTab(enabledTabs[0]);
    }
  }, [enabledTabs, tab]);

  if (enabledTabs.length === 0) return null;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-6 overflow-auto px-8 pt-6 pb-8">
      <Tabs value={tab} onValueChange={(next) => setTab(next as MarketingTabId)}>
        <TabsList variant="line">
          {flags.marketingPostsEnabled ? (
            <TabsTrigger value="calendar">{t`Calendar`}</TabsTrigger>
          ) : null}
          {flags.marketingAdsDashboardEnabled ? (
            <TabsTrigger value="campaigns">{t`Campaigns`}</TabsTrigger>
          ) : null}
          {flags.instagramEngagementEnabled ? (
            <TabsTrigger value="engagement">{t`Engagement`}</TabsTrigger>
          ) : null}
        </TabsList>
      </Tabs>

      {tab === "calendar" && flags.marketingPostsEnabled ? <MarketingCalendarTab /> : null}
      {tab === "campaigns" && flags.marketingAdsDashboardEnabled ? <MarketingCampaignsTab /> : null}
      {tab === "engagement" && flags.instagramEngagementEnabled ? <MarketingEngagementTab /> : null}
    </div>
  );
}
