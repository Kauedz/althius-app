import type {
  AdDailyPoint,
  MarketingAdPlatform,
  MarketingConnectionState,
} from "@althius/contracts";
import { MARKETING_AD_PLATFORMS } from "@althius/contracts";
import { Badge, BrandPulse, Button, Checkbox, CountUp, cn, Input } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Eye,
  Link2,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  WalletMinimal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SubtleNumber } from "../../components/SubtleNumber";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { useMarketingAds } from "../../lib/marketing/use-marketing-ads";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";

const PLATFORM_LABELS: Record<MarketingAdPlatform, string> = {
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
  linkedin_ads: "LinkedIn Ads",
};

const PLATFORM_SLUGS: Record<MarketingAdPlatform, string> = {
  meta_ads: "metaads",
  google_ads: "googleads",
  linkedin_ads: "linkedin_ads",
};

const GROUP_SEPARATOR = new Intl.NumberFormat().format(1000).replace(/\d/g, "") || "";

const SEGMENT_GROUP_CLASS =
  "inline-flex flex-wrap items-center gap-0.5 rounded-full border border-border/60 bg-muted/60 p-1";

function segmentItemClass(active: boolean) {
  return cn(
    "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors",
    "focus-brand cursor-pointer select-none",
    active ? "bg-panel text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
  );
}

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

type DailyMetric = "spend" | "impressions" | "clicks" | "leads";
type SortField = "name" | "spend" | "clicks" | "ctr" | "leads" | "cpl";

function campaignStatusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "active" || normalized === "live" || normalized === "enabled") {
    return "border-success/30 bg-success/12 text-success";
  }
  if (normalized === "paused") {
    return "border-warning/30 bg-warning/12 text-warning";
  }
  return "border-border/60 bg-muted/50 text-muted-foreground";
}

function formatCompactAxis(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(Math.round(value));
}

function DailyPerformanceChart({ daily }: { daily: AdDailyPoint[] }) {
  const { t } = useLingui();
  const [metric, setMetric] = useState<DailyMetric>("clicks");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const currencies = useMemo(() => [...new Set(daily.map((point) => point.currency))], [daily]);
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const activeCurrency =
    selectedCurrency && currencies.includes(selectedCurrency)
      ? selectedCurrency
      : (currencies[0] ?? "BRL");

  const points = useMemo(() => {
    return daily
      .filter((point) => point.currency === activeCurrency)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [activeCurrency, daily]);

  if (points.length === 0) return null;

  const metricValueOf = (point: AdDailyPoint): number => {
    if (metric === "spend") return Number(point.spendMicros) / 1_000_000;
    if (metric === "impressions") return point.impressions;
    if (metric === "clicks") return point.clicks;
    return point.leads;
  };

  const formatPointValue = (point: AdDailyPoint): string => {
    if (metric === "spend") return formatCurrencyMicros(point.spendMicros, point.currency);
    return metricValueOf(point).toLocaleString();
  };

  const values = points.map(metricValueOf);
  const rawMax = Math.max(...values, 1);
  const yMax = rawMax * 1.15;
  const width = 640;
  const height = 180;
  const padX = 12;
  const padTop = 14;
  const padBottom = 18;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const coords = points.map((point, index) => {
    const x =
      points.length === 1 ? padX + chartW / 2 : padX + (index / (points.length - 1)) * chartW;
    const y = padTop + chartH - (metricValueOf(point) / yMax) * chartH;
    return { x, y, point };
  });

  const linePath = coords
    .map((pt, index) => `${index === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");
  const firstCoord = coords[0];
  const lastCoord = coords[coords.length - 1];
  const areaPath =
    firstCoord && lastCoord
      ? `${linePath} L ${lastCoord.x.toFixed(1)} ${(padTop + chartH).toFixed(1)} L ${firstCoord.x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`
      : "";

  const hovered = hoveredIndex !== null ? coords[hoveredIndex] : undefined;
  const midIndex = Math.floor(points.length / 2);

  return (
    <section
      aria-label={t`Daily performance`}
      className="flex flex-col gap-4 rounded-xl border border-border/60 bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[15px] font-normal tracking-tight text-foreground">
            {t`Daily performance`}
          </h3>
          {currencies.length > 1 ? (
            <fieldset aria-label={t`Currency`} className={cn("m-0", SEGMENT_GROUP_CLASS)}>
              {currencies.map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setSelectedCurrency(cur)}
                  className={cn(segmentItemClass(activeCurrency === cur), "h-6 px-2.5 text-[11px]")}
                >
                  {cur}
                </button>
              ))}
            </fieldset>
          ) : (
            <Badge
              variant="outline"
              className="h-6 rounded-full border-border/60 px-2.5 text-[11px] font-normal text-muted-foreground"
            >
              {activeCurrency}
            </Badge>
          )}
        </div>

        <fieldset aria-label={t`Chart metric`} className={cn("m-0", SEGMENT_GROUP_CLASS)}>
          {(
            [
              ["spend", t`Spend`],
              ["impressions", t`Impressions`],
              ["clicks", t`Clicks`],
              ["leads", t`Leads`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              className={segmentItemClass(metric === key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="relative">
        {hovered ? (
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground tabular-nums">
            <span>{hovered.point.date}</span>
            <span className="font-medium text-foreground">{formatPointValue(hovered.point)}</span>
          </div>
        ) : (
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground tabular-nums">
            <span>
              {points[0]?.date} – {points[points.length - 1]?.date}
            </span>
            <span>{t`Peak: ${formatCompactAxis(rawMax)}`}</span>
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full overflow-visible text-foreground"
          role="img"
          aria-label={t`Daily ${metric} chart`}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            if (box.width <= 0 || coords.length === 0) return;
            const svgX = ((event.clientX - box.left) / box.width) * width;
            let best = 0;
            let bestDist = Number.POSITIVE_INFINITY;
            for (let i = 0; i < coords.length; i++) {
              const dist = Math.abs((coords[i]?.x ?? 0) - svgX);
              if (dist < bestDist) {
                bestDist = dist;
                best = i;
              }
            }
            setHoveredIndex(best);
          }}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <defs>
            <linearGradient id="ads-daily-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.06" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + chartH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--border)"
                strokeOpacity="0.5"
                strokeDasharray="3 3"
              />
            );
          })}

          {areaPath ? <path d={areaPath} fill="url(#ads-daily-area)" /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {coords.map((pt, index) => {
            const isLast = index === coords.length - 1;
            const isHovered = hoveredIndex === index;
            return (
              <circle
                key={pt.point.date}
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 4.5 : isLast ? 4 : 2}
                fill={isLast ? "var(--primary)" : "currentColor"}
                fillOpacity={isLast || isHovered ? 1 : 0.55}
              />
            );
          })}
        </svg>

        <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
          <span>{points[0]?.date}</span>
          {points.length > 2 ? <span>{points[midIndex]?.date}</span> : null}
          {points.length > 1 ? <span>{points[points.length - 1]?.date}</span> : null}
        </div>
      </div>
    </section>
  );
}

export function MarketingCampaignsTab() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(30);
  const [platformFilter, setPlatformFilter] = useState<"all" | MarketingAdPlatform>("all");
  const [campaignQuery, setCampaignQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortField, setSortField] = useState<SortField>("spend");
  const [sortDesc, setSortDesc] = useState(true);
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

  const availableStatuses = useMemo(() => {
    if (!overview) return [];
    return [...new Set(overview.campaigns.map((cmp) => cmp.status))];
  }, [overview]);

  const filteredCampaigns = useMemo(() => {
    if (!overview) return [];
    const q = campaignQuery.trim().toLowerCase();
    const list = overview.campaigns.filter((cmp) => {
      if (statusFilter !== "all" && cmp.status !== statusFilter) return false;
      if (q && !`${cmp.name} ${cmp.adAccountName}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return list.slice().sort((a, b) => {
      let diff = 0;
      if (sortField === "name") diff = a.name.localeCompare(b.name);
      else if (sortField === "spend") diff = Number(a.spendMicros) - Number(b.spendMicros);
      else if (sortField === "clicks") diff = a.clicks - b.clicks;
      else if (sortField === "ctr") diff = (a.ctr ?? -1) - (b.ctr ?? -1);
      else if (sortField === "leads") diff = a.leads - b.leads;
      else if (sortField === "cpl") diff = Number(a.cplMicros ?? 0) - Number(b.cplMicros ?? 0);
      return sortDesc ? -diff : diff;
    });
  }, [campaignQuery, overview, sortDesc, sortField, statusFilter]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDesc((prev) => !prev);
      return;
    }
    setSortField(field);
    setSortDesc(field !== "name");
  }

  const hasAccounts = (overview?.accounts.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Top header + ad network connections */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[20px] font-light tracking-tight text-foreground">{t`Campaigns`}</h2>
          <Badge
            variant="outline"
            className={cn("h-6 gap-1.5 rounded-full px-2.5 text-[12px] font-normal", banner.tone)}
          >
            {connState === "syncing" ? (
              <BrandPulse size="sm" aria-hidden="true" />
            ) : (
              <BannerIcon aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <span>{banner.label}</span>
          </Badge>
          {overview?.period.todayExcluded ? (
            <span className="text-xs text-muted-foreground">
              {t`Today excluded (partial data)`}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {MARKETING_AD_PLATFORMS.map((platform) => {
            const label = PLATFORM_LABELS[platform];
            const isPrimaryConnect =
              !hasAccounts &&
              platform === "meta_ads" &&
              connState !== "composio_off" &&
              !appSetupNeeded.includes(platform);
            return (
              <Button
                key={platform}
                type="button"
                variant={isPrimaryConnect ? "default" : "outline"}
                size="sm"
                disabled={
                  busyConnect === platform ||
                  appSetupNeeded.includes(platform) ||
                  connState === "composio_off"
                }
                className="h-8 gap-1.5 rounded-full px-3 text-xs font-medium"
                onClick={() => void handleConnect(platform)}
              >
                <ConnectorMark
                  name={label}
                  slug={PLATFORM_SLUGS[platform]}
                  size={14}
                  className={isPrimaryConnect ? "brightness-0 invert" : undefined}
                />
                <span>{label}</span>
              </Button>
            );
          })}
        </div>
      </div>

      {/* Filters + sync / analyze actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <fieldset aria-label={t`Date window`} className={cn("m-0", SEGMENT_GROUP_CLASS)}>
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={segmentItemClass(rangeDays === days)}
              >
                {days}d
              </button>
            ))}
          </fieldset>

          <fieldset aria-label={t`Filter by ad network`} className={cn("m-0", SEGMENT_GROUP_CLASS)}>
            {(["all", ...MARKETING_AD_PLATFORMS] as const).map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => setPlatformFilter(plat)}
                className={segmentItemClass(platformFilter === plat)}
              >
                {plat !== "all" ? (
                  <ConnectorMark
                    name={PLATFORM_LABELS[plat]}
                    slug={PLATFORM_SLUGS[plat]}
                    size={14}
                  />
                ) : null}
                <span>{plat === "all" ? t`All` : PLATFORM_LABELS[plat]}</span>
              </button>
            ))}
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-full px-3 text-xs"
            disabled={ads.syncing}
            onClick={() =>
              void ads
                .syncNow(platformFilter !== "all" ? { platform: platformFilter } : undefined)
                .catch(() => undefined)
            }
          >
            {ads.syncing ? (
              <BrandPulse size="sm" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" className="size-3.5" />
            )}
            <span>{t`Refresh now`}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => void askBotAnalysis()}
          >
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
        <section aria-label={t`Ad accounts`} className="flex flex-col gap-2">
          <span className="label-brand">{t`Ad accounts`}</span>
          <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card">
            {overview.accounts.map((account) => (
              <label
                key={account.id}
                htmlFor={`ad-account-${account.id}`}
                className="flex min-h-10 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-[13px] transition-colors hover:bg-foreground/[0.03]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Checkbox
                    id={`ad-account-${account.id}`}
                    checked={account.selected}
                    onCheckedChange={(checked) =>
                      void ads.selectAccount(account.id, Boolean(checked))
                    }
                  />
                  <span className="truncate font-medium text-foreground">{account.name}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {account.currency}
                </span>
              </label>
            ))}
          </div>
        </section>
      ) : null}

      {overview && overview.totalsByCurrency.length > 0 ? (
        <div className="flex flex-col gap-3">
          {overview.totalsByCurrency.map((bucket) => (
            <section
              key={bucket.currency}
              aria-label={t`Totals in ${bucket.currency}`}
              className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
            >
              <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/60 bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-brand">
                    {t`Spend`} ({bucket.currency})
                  </span>
                  <WalletMinimal
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                </div>
                <p className="text-3xl font-light tracking-tight text-foreground tabular-nums">
                  <SubtleNumber
                    value={Number(bucket.spendMicros)}
                    format={(micros) => formatCurrencyMicros(String(micros), bucket.currency)}
                  />
                </p>
              </div>

              <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/60 bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-brand">{t`Impressions`}</span>
                  <Eye aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/70" />
                </div>
                <p className="text-4xl font-light tracking-tight text-foreground tabular-nums">
                  <CountUp to={bucket.impressions} trigger="load" separator={GROUP_SEPARATOR} />
                </p>
              </div>

              <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/60 bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-brand">{t`Clicks`}</span>
                  <MousePointerClick
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                </div>
                <p className="text-4xl font-light tracking-tight text-foreground tabular-nums">
                  <CountUp to={bucket.clicks} trigger="load" separator={GROUP_SEPARATOR} />
                </p>
              </div>

              <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/60 bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-brand">{t`CTR`}</span>
                  <TrendingUp
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                </div>
                <p className="text-4xl font-light tracking-tight text-foreground tabular-nums">
                  {bucket.ctr === null ? (
                    "—"
                  ) : (
                    <CountUp
                      to={Number((bucket.ctr * 100).toFixed(2))}
                      decimals={2}
                      suffix="%"
                      trigger="load"
                    />
                  )}
                </p>
              </div>

              <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/60 bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-brand">{t`Leads & CPL`}</span>
                  <Users
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                </div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-4xl font-light tracking-tight text-foreground">
                    <CountUp to={bucket.leads} trigger="load" />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {bucket.leads > 0 && bucket.cplMicros
                      ? `(${formatCurrencyMicros(bucket.cplMicros, bucket.currency)})`
                      : "(—)"}
                  </span>
                </div>
              </div>
            </section>
          ))}
        </div>
      ) : overview && !ads.loading ? (
        <p className="text-sm text-muted-foreground">
          {t`No campaign metrics recorded in this period.`}
        </p>
      ) : null}

      {overview && overview.daily.length > 0 ? (
        <DailyPerformanceChart daily={overview.daily} />
      ) : null}

      {overview && overview.campaigns.length > 0 ? (
        <section aria-label={t`Campaigns list`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={campaignQuery}
                  onChange={(event) => setCampaignQuery(event.target.value)}
                  placeholder={t`Search campaigns...`}
                  aria-label={t`Search campaigns...`}
                  className="h-8 rounded-full border-border/60 bg-panel pl-8 text-xs"
                />
              </div>

              {availableStatuses.length > 1 ? (
                <fieldset
                  aria-label={t`Filter by status`}
                  className={cn("m-0", SEGMENT_GROUP_CLASS)}
                >
                  <button
                    type="button"
                    onClick={() => setStatusFilter("all")}
                    className={segmentItemClass(statusFilter === "all")}
                  >
                    {t`All`}
                  </button>
                  {availableStatuses.map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={cn(segmentItemClass(statusFilter === status), "capitalize")}
                    >
                      {status}
                    </button>
                  ))}
                </fieldset>
              ) : null}
            </div>

            <span className="text-xs text-muted-foreground tabular-nums">
              {filteredCampaigns.length === 1
                ? t`${filteredCampaigns.length} campaign`
                : t`${filteredCampaigns.length} campaigns`}
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-border/60 bg-card">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="border-b border-border/60">
                  <tr className="h-10">
                    <th className="px-4 py-2 font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("name")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`Campaign`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                    <th className="label-brand px-3 py-2 font-normal">{t`Network`}</th>
                    <th className="label-brand px-3 py-2 font-normal">{t`Account`}</th>
                    <th className="label-brand px-3 py-2 font-normal">{t`Status`}</th>
                    <th className="px-3 py-2 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("spend")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`Spend`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("clicks")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`Clicks`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("ctr")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`CTR`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("leads")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`Leads`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                    <th className="px-4 py-2 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleSort("cpl")}
                        className="label-brand inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <span>{t`CPL`}</span>
                        <ArrowUpDown aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredCampaigns.map((cmp) => (
                    <tr
                      key={`${cmp.id}-${cmp.currency}`}
                      className="min-h-11 transition-colors hover:bg-foreground/[0.03]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{cmp.name}</div>
                        {cmp.objective ? (
                          <div className="text-[11px] text-muted-foreground">{cmp.objective}</div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">
                        <span className="inline-flex items-center gap-2">
                          <ConnectorMark
                            name={PLATFORM_LABELS[cmp.platform]}
                            slug={PLATFORM_SLUGS[cmp.platform]}
                            size={16}
                          />
                          <span>{PLATFORM_LABELS[cmp.platform]}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{cmp.adAccountName}</td>
                      <td className="px-3 py-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-[22px] rounded-full px-2 text-[12px] font-normal capitalize",
                            campaignStatusTone(cmp.status),
                          )}
                        >
                          {cmp.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-foreground tabular-nums">
                        {formatCurrencyMicros(cmp.spendMicros, cmp.currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-foreground tabular-nums">
                        {cmp.clicks.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right text-muted-foreground tabular-nums">
                        {formatPercent(cmp.ctr)}
                      </td>
                      <td className="px-3 py-3 text-right text-foreground tabular-nums">
                        {cmp.leads}
                      </td>
                      <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                        {cmp.cplMicros ? formatCurrencyMicros(cmp.cplMicros, cmp.currency) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
