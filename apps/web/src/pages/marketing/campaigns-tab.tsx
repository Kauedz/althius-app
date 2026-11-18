import type {
  AdDailyPoint,
  MarketingAdPlatform,
  MarketingConnectionState,
} from "@althius/contracts";
import { MARKETING_AD_PLATFORMS } from "@althius/contracts";
import { Badge, Button, Checkbox, cn, Input } from "@althius/ui-web";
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

type DailyMetric = "spend" | "impressions" | "clicks" | "leads";
type SortField = "name" | "spend" | "clicks" | "ctr" | "leads" | "cpl";

function campaignStatusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "active" || normalized === "live" || normalized === "enabled") {
    return "border-success/40 bg-success/10 text-success";
  }
  if (normalized === "paused") {
    return "border-warning/40 bg-warning/10 text-warning";
  }
  return "border-border bg-muted/60 text-muted-foreground";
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
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">{t`Daily performance`}</h3>
          {currencies.length > 1 ? (
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
              {currencies.map((cur) => (
                <Button
                  key={cur}
                  type="button"
                  variant={activeCurrency === cur ? "secondary" : "ghost"}
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setSelectedCurrency(cur)}
                >
                  {cur}
                </Button>
              ))}
            </div>
          ) : (
            <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {activeCurrency}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-0.5">
          {(
            [
              ["spend", t`Spend`],
              ["impressions", t`Impressions`],
              ["clicks", t`Clicks`],
              ["leads", t`Leads`],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={metric === key ? "secondary" : "ghost"}
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => setMetric(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className="relative">
        {hovered ? (
          <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground tabular-nums">
            <span>{hovered.point.date}</span>
            <span className="font-semibold text-foreground">{formatPointValue(hovered.point)}</span>
          </div>
        ) : (
          <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground tabular-nums">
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
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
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
                stroke="currentColor"
                strokeOpacity="0.1"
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
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {coords.map((pt, index) => (
            <circle
              key={pt.point.date}
              cx={pt.x}
              cy={pt.y}
              r={hoveredIndex === index ? 4.5 : 2.5}
              fill="currentColor"
              fillOpacity={hoveredIndex === index ? 1 : 0.7}
            />
          ))}
        </svg>

        <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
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
              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t`Spend`} ({bucket.currency})
                  </span>
                  <WalletMinimal aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <p className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                    <SubtleNumber
                      value={Number(bucket.spendMicros)}
                      format={(micros) => formatCurrencyMicros(String(micros), bucket.currency)}
                    />
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">{t`Impressions`}</span>
                  <Eye aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <p className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                    <SubtleNumber value={bucket.impressions} />
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">{t`Clicks`}</span>
                  <MousePointerClick
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <p className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                    <SubtleNumber value={bucket.clicks} />
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">{t`CTR`}</span>
                  <TrendingUp aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <p className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                    {formatPercent(bucket.ctr)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">{t`Leads & CPL`}</span>
                  <Users aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <p className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                    {bucket.leads > 0 && bucket.cplMicros
                      ? `${bucket.leads} (${formatCurrencyMicros(bucket.cplMicros, bucket.currency)})`
                      : `${bucket.leads} (—)`}
                  </p>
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
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={campaignQuery}
                  onChange={(event) => setCampaignQuery(event.target.value)}
                  placeholder={t`Search campaigns...`}
                  aria-label={t`Search campaigns...`}
                  className="h-8 bg-background pl-8 text-xs"
                />
              </div>

              {availableStatuses.length > 1 ? (
                <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
                  <Button
                    type="button"
                    variant={statusFilter === "all" ? "secondary" : "ghost"}
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setStatusFilter("all")}
                  >
                    {t`All`}
                  </Button>
                  {availableStatuses.map((status) => (
                    <Button
                      key={status}
                      type="button"
                      variant={statusFilter === status ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7 px-2.5 text-xs capitalize"
                      onClick={() => setStatusFilter(status)}
                    >
                      {status}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>

            <span className="text-xs text-muted-foreground tabular-nums">
              {filteredCampaigns.length === 1
                ? t`${filteredCampaigns.length} campaign`
                : t`${filteredCampaigns.length} campaigns`}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/30 text-muted-foreground">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("name")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`Campaign`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-medium">{t`Network`}</th>
                  <th className="px-3 py-2.5 font-medium">{t`Account`}</th>
                  <th className="px-3 py-2.5 font-medium">{t`Status`}</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("spend")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`Spend`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("clicks")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`Clicks`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("ctr")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`CTR`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("leads")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`Leads`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("cpl")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <span>{t`CPL`}</span>
                      <ArrowUpDown aria-hidden="true" className="size-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredCampaigns.map((cmp) => (
                  <tr key={`${cmp.id}-${cmp.currency}`} className="hover:bg-muted/30">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-foreground">{cmp.name}</div>
                      {cmp.objective ? (
                        <div className="text-[11px] text-muted-foreground">{cmp.objective}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {PLATFORM_LABELS[cmp.platform]}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{cmp.adAccountName}</td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          "px-2 py-0.5 text-[11px] font-medium capitalize",
                          campaignStatusTone(cmp.status),
                        )}
                      >
                        {cmp.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                      {formatCurrencyMicros(cmp.spendMicros, cmp.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {cmp.clicks.toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatPercent(cmp.ctr)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cmp.leads}</td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {cmp.cplMicros ? formatCurrencyMicros(cmp.cplMicros, cmp.currency) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
