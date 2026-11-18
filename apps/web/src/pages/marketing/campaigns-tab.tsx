import type { MarketingAdPlatform, MarketingConnectionState } from "@althius/contracts";
import { MARKETING_AD_PLATFORMS } from "@althius/contracts";
import { Badge, Button, Checkbox, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { AlertTriangle, CheckCircle2, Clock, Link2, MessageSquare, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SubtleNumber } from "../../components/SubtleNumber";
import { useMarketingAds } from "../../lib/marketing/use-marketing-ads";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";

const PLATFORM_LABELS: Record<MarketingAdPlatform, string> = {
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
  linkedin_ads: "LinkedIn Ads",
};

function formatCurrencyMicros(microsStr: string, currency: string): string {
  const value = Number(microsStr) / 1_000_000;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function formatPercent(ctr: number | null): string {
  if (ctr === null) return "—";
  return `${(ctr * 100).toFixed(2)}%`;
}

function daysAgoKey(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function MarketingCampaignsTab() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(30);
  const [platformFilter, setPlatformFilter] = useState<"all" | MarketingAdPlatform>("all");
  const [busyConnect, setBusyConnect] = useState<MarketingAdPlatform | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const from = useMemo(() => daysAgoKey(rangeDays), [rangeDays]);
  const to = useMemo(() => daysAgoKey(1), []);

  const ads = useMarketingAds({
    enabled: true,
    ...(platformFilter !== "all" ? { platform: platformFilter } : {}),
    from,
    to,
  });

  const connectionMessages: Record<
    MarketingConnectionState,
    { label: string; tone: string; Icon: typeof CheckCircle2 }
  > = {
    feature_off: {
      label: t`Ads dashboard disabled.`,
      tone: "border-border bg-muted text-muted-foreground",
      Icon: Clock,
    },
    composio_off: {
      label: t`Connect your ads provider to see campaigns.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    needs_platform_app: {
      label: t`Some ad networks need an OAuth app configured on this server.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    needs_reconnect: {
      label: t`At least one ad connection needs re-authorization.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    api_url_not_public: {
      label: t`Public HTTPS API URL needed.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    disconnected: {
      label: t`Connect Meta Ads, Google Ads, or LinkedIn Ads to inspect metrics.`,
      tone: "border-border bg-card text-muted-foreground",
      Icon: Link2,
    },
    connected_no_accounts: {
      label: t`Connected — click Refresh to import accessible ad accounts.`,
      tone: "border-primary/30 bg-primary/10 text-primary",
      Icon: Clock,
    },
    syncing: {
      label: t`Syncing ad metrics...`,
      tone: "border-primary/30 bg-primary/10 text-primary",
      Icon: RefreshCw,
    },
    stale: {
      label: t`Metrics are stale; trigger a refresh.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: Clock,
    },
    partial: {
      label: t`Some ad accounts could not be updated on the last pass.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    rate_limited: {
      label: t`Provider rate limit reached; manual sync waits 1 hour per account.`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: Clock,
    },
    error: {
      label: t`Could not sync ad accounts.`,
      tone: "border-destructive/40 bg-destructive/10 text-destructive",
      Icon: AlertTriangle,
    },
    ok: {
      label: t`Synced read-only metrics.`,
      tone: "border-success/40 bg-success/10 text-success",
      Icon: CheckCircle2,
    },
  };

  async function handleConnect(platform: MarketingAdPlatform) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyConnect(platform);
    setConnectError(null);
    try {
      const outcome = await ads.connectPlatform(platform, controller.signal);
      // A new connection has no accounts yet: import them right away instead of waiting for a click.
      if (outcome === "connected") {
        await ads.syncNow({ platform }).catch(() => undefined);
      }
    } catch (error) {
      const label = PLATFORM_LABELS[platform];
      setConnectError(errorText(error, t`Could not connect ${label}.`));
    } finally {
      setBusyConnect(null);
    }
  }

  async function askBotAnalysis() {
    const prompt = t`Analyze our Meta, Google, and LinkedIn Ads campaigns for the last ${rangeDays} days and summarize efficiency per currency.`;
    try {
      const bots = await rpc.bots.list();
      const target = bots.find((b) => !b.archivedAt) ?? bots[0];
      if (!target) {
        navigate("/app");
        return;
      }
      await rpc.threads.send({ botId: target.id, text: prompt });
      navigate(`/app/${encodeURIComponent(target.id)}`);
    } catch {
      navigate("/app");
    }
  }

  const overview = ads.overview;
  const connState = overview?.connectionState ?? "disconnected";
  const appSetupNeeded = overview?.appSetupNeeded ?? [];
  const banner = connectionMessages[connState];
  const BannerIcon = banner.Icon;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={cn("gap-1.5 font-normal", banner.tone)}>
            <BannerIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{banner.label}</span>
          </Badge>
          {overview?.period.todayExcluded ? (
            <span className="text-xs text-muted-foreground">
              {t`Today excluded (partial data)`}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {MARKETING_AD_PLATFORMS.map((platform) => (
            <Button
              key={platform}
              type="button"
              variant="outline"
              size="sm"
              disabled={
                busyConnect === platform ||
                appSetupNeeded.includes(platform) ||
                connState === "composio_off"
              }
              className="h-7 px-2.5 text-xs"
              onClick={() => void handleConnect(platform)}
            >
              <Link2 aria-hidden="true" className="size-3" />
              <span>{PLATFORM_LABELS[platform]}</span>
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <fieldset
            aria-label={t`Date window`}
            className="m-0 flex items-center gap-1 rounded-lg border border-border bg-card p-0.5"
          >
            {([7, 14, 30] as const).map((days) => (
              <Button
                key={days}
                type="button"
                variant={rangeDays === days ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setRangeDays(days)}
              >
                {days}d
              </Button>
            ))}
          </fieldset>

          <fieldset
            aria-label={t`Filter by ad network`}
            className="m-0 flex items-center gap-1 rounded-lg border border-border bg-card p-0.5"
          >
            {(["all", ...MARKETING_AD_PLATFORMS] as const).map((plat) => (
              <Button
                key={plat}
                type="button"
                variant={platformFilter === plat ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setPlatformFilter(plat)}
              >
                {plat === "all" ? t`All` : PLATFORM_LABELS[plat]}
              </Button>
            ))}
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={ads.syncing}
            onClick={() =>
              void ads
                .syncNow(platformFilter !== "all" ? { platform: platformFilter } : undefined)
                .catch(() => undefined)
            }
          >
            <RefreshCw
              aria-hidden="true"
              className={cn("size-3.5", ads.syncing && "animate-spin")}
            />
            <span>{t`Refresh now`}</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void askBotAnalysis()}>
            <MessageSquare aria-hidden="true" className="size-3.5" />
            <span>{t`Ask bot to analyze`}</span>
          </Button>
        </div>
      </div>

      {appSetupNeeded.map((platform) => {
        const label = PLATFORM_LABELS[platform];
        return (
          <p key={platform} className="text-xs text-warning">
            {t`${label} needs an OAuth app configured on this server before it can connect.`}
          </p>
        );
      })}
      {connectError ? <p className="text-xs text-destructive">{connectError}</p> : null}
      {ads.syncError ? <p className="text-xs text-destructive">{ads.syncError}</p> : null}
      {ads.error ? (
        <p className="text-xs text-destructive">{t`Could not load ad campaigns.`}</p>
      ) : null}

      {overview && overview.accounts.length > 0 ? (
        <section aria-label={t`Ad accounts`} className="flex flex-wrap items-center gap-2">
          {overview.accounts.map((account) => (
            <label
              key={account.id}
              htmlFor={`ad-account-${account.id}`}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
            >
              <Checkbox
                id={`ad-account-${account.id}`}
                checked={account.selected}
                onCheckedChange={(checked) => void ads.selectAccount(account.id, Boolean(checked))}
              />
              <span className="font-medium text-foreground">{account.name}</span>
              <span className="text-muted-foreground">({account.currency})</span>
            </label>
          ))}
        </section>
      ) : null}

      {overview && overview.totalsByCurrency.length > 0 ? (
        <div className="flex flex-col gap-3">
          {overview.totalsByCurrency.map((bucket) => (
            <section
              key={bucket.currency}
              aria-label={t`Totals in ${bucket.currency}`}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
            >
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">
                  {t`Spend`} ({bucket.currency})
                </p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  <SubtleNumber
                    value={Number(bucket.spendMicros)}
                    format={(micros) => formatCurrencyMicros(String(micros), bucket.currency)}
                  />
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">{t`Impressions`}</p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  <SubtleNumber value={bucket.impressions} />
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">{t`Clicks`}</p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  <SubtleNumber value={bucket.clicks} />
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">{t`CTR`}</p>
                <p className="mt-1 text-xl font-semibold text-foreground tabular-nums">
                  {formatPercent(bucket.ctr)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">{t`Leads & CPL`}</p>
                <p className="mt-1 text-xl font-semibold text-foreground tabular-nums">
                  {bucket.leads > 0 && bucket.cplMicros
                    ? `${bucket.leads} (${formatCurrencyMicros(bucket.cplMicros, bucket.currency)})`
                    : `${bucket.leads} (—)`}
                </p>
              </div>
            </section>
          ))}
        </div>
      ) : overview && !ads.loading ? (
        <p className="text-sm text-muted-foreground">
          {t`No campaign metrics recorded in this period.`}
        </p>
      ) : null}

      {overview && overview.campaigns.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{t`Campaign`}</th>
                <th className="px-3 py-2 font-medium">{t`Network`}</th>
                <th className="px-3 py-2 font-medium">{t`Account`}</th>
                <th className="px-3 py-2 font-medium">{t`Status`}</th>
                <th className="px-3 py-2 text-right font-medium">{t`Spend`}</th>
                <th className="px-3 py-2 text-right font-medium">{t`Clicks`}</th>
                <th className="px-3 py-2 text-right font-medium">{t`CTR`}</th>
                <th className="px-3 py-2 text-right font-medium">{t`Leads`}</th>
                <th className="px-3 py-2 text-right font-medium">{t`CPL`}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {overview.campaigns.map((cmp) => (
                <tr key={`${cmp.id}-${cmp.currency}`} className="hover:bg-muted/30">
                  <td className="px-3 py-2 font-medium text-foreground">{cmp.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {PLATFORM_LABELS[cmp.platform]}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{cmp.adAccountName}</td>
                  <td className="px-3 py-2">
                    <Badge variant="outline" className="text-[11px] font-normal">
                      {cmp.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMicros(cmp.spendMicros, cmp.currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {cmp.clicks.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatPercent(cmp.ctr)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{cmp.leads}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {cmp.cplMicros ? formatCurrencyMicros(cmp.cplMicros, cmp.currency) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
