import type { ContentPost, MarketingPostPlatform, MarketingPostStatus } from "@althius/contracts";
import { Button, cn, Input, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SubtleNumber } from "../../components/SubtleNumber";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import {
  addDays,
  formatMonthKey,
  keyToMs,
  mondayOf,
  monthGridCells,
  parseMonthKey,
  shiftMonthKey,
  weekOf,
} from "../../lib/calendar/date-grid";
import {
  useMarketingChannels,
  useMarketingPosts,
  useMarketingStatus,
} from "../../lib/marketing/use-marketing-calendar";
import { rpc } from "../../lib/rpc";
import { ChannelsStrip } from "./channels-strip";
import { PostComposerSheet } from "./post-composer-sheet";
import { PlatformMark, PostStatusBadge, postStatusLabel } from "./post-status-badge";

const WEEKDAY_HEADER_KEYS = [
  "2026-01-05",
  "2026-01-06",
  "2026-01-07",
  "2026-01-08",
  "2026-01-09",
  "2026-01-10",
  "2026-01-11",
];

const HOURS_24 = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
const HOUR_HEIGHT = 48;
const MAX_MONTH_EVENTS = 3;

function currentMonthKey(): string {
  const now = new Date();
  return formatMonthKey(now.getUTCFullYear(), now.getUTCMonth() + 1);
}

function monthRange(monthKey: string): { from: string; to: string } {
  const cells = monthGridCells(parseMonthKey(monthKey).year, parseMonthKey(monthKey).month);
  const first = cells[0]?.key ?? `${monthKey}-01`;
  const last = cells[cells.length - 1]?.key ?? `${monthKey}-28`;
  return {
    from: `${first}T00:00:00.000Z`,
    to: `${last}T23:59:59.999Z`,
  };
}

function localDayKeyOfIso(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localClockOfIso(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function localTopOfIso(iso: string): number {
  const date = new Date(iso);
  return (date.getHours() + date.getMinutes() / 60) * HOUR_HEIGHT;
}

function statusDotClass(status: MarketingPostStatus): string {
  if (status === "published") return "bg-success";
  if (status === "scheduled" || status === "approved") return "bg-primary";
  if (status === "proposed" || status === "publishing" || status === "uncertain")
    return "bg-warning";
  if (status === "failed" || status === "rejected") return "bg-destructive";
  return "bg-muted-foreground";
}

function CalendarEventCard({
  post,
  onClick,
  className,
}: {
  post: ContentPost;
  onClick: () => void;
  className?: string;
}) {
  const { t } = useLingui();
  const statusText = postStatusLabel(post.status, t);
  const timeText = post.scheduledAt ? localClockOfIso(post.scheduledAt) : "";
  const titleText = post.title || post.caption;

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${statusText}${timeText ? ` · ${timeText}` : ""} — ${titleText}`}
      className={cn(
        "focus-brand flex h-7 w-full items-center gap-1.5 overflow-hidden rounded-[6px] bg-foreground/[0.045] pe-2 text-start text-[12.5px] transition-colors duration-[120ms] hover:bg-foreground/[0.08] motion-reduce:transition-none",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "my-1 w-[3px] shrink-0 self-stretch rounded-full",
          statusDotClass(post.status),
        )}
      />
      <PlatformMark platform={post.platform} size={14} />
      {timeText ? (
        <span className="shrink-0 text-[11px] font-normal text-muted-foreground tabular-nums">
          {timeText}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{titleText}</span>
      <span className="sr-only">{statusText}</span>
    </button>
  );
}

function CurrentTimeIndicator({ dayKey, todayKey }: { dayKey: string; todayKey: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  if (dayKey !== todayKey) return null;
  const top = (now.getHours() + now.getMinutes() / 60) * HOUR_HEIGHT;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
      style={{ top: `${top}px`, transform: "translateY(-50%)" }}
    >
      <div className="-ms-1 size-2 shrink-0 rounded-full bg-destructive" />
      <div className="h-px flex-1 bg-destructive" />
    </div>
  );
}

export function MarketingCalendarTab() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const todayKey = useMemo(() => localDayKeyOfIso(new Date().toISOString()), []);
  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [weekMonday, setWeekMonday] = useState(() => mondayOf(todayKey));
  const [platformFilter, setPlatformFilter] = useState<"all" | MarketingPostPlatform>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ContentPost | null>(null);
  const [defaultDateKey, setDefaultDateKey] = useState<string | null>(null);

  const { year, month } = parseMonthKey(monthKey);
  const cells = useMemo(() => monthGridCells(year, month), [year, month]);
  const weekDays = useMemo(() => weekOf(weekMonday), [weekMonday]);
  const range = useMemo(() => {
    if (viewMode === "week") {
      return {
        from: `${weekDays[0] ?? weekMonday}T00:00:00.000Z`,
        to: `${weekDays[6] ?? weekMonday}T23:59:59.999Z`,
      };
    }
    return monthRange(monthKey);
  }, [monthKey, viewMode, weekDays, weekMonday]);

  const statusQuery = useMarketingStatus(true);
  const channelsApi = useMarketingChannels(true);
  const postsApi = useMarketingPosts({
    enabled: true,
    ...(platformFilter !== "all" ? { platform: platformFilter } : {}),
    from: range.from,
    to: range.to,
  });

  // Load unscheduled drafts/proposals separately so backlog never disappears across month switches.
  const backlogApi = useMarketingPosts({
    enabled: true,
    ...(platformFilter !== "all" ? { platform: platformFilter } : {}),
  });

  const { byDay, unscheduled, counts } = useMemo(() => {
    const map = new Map<string, ContentPost[]>();
    const unsched: ContentPost[] = [];
    let proposed = 0;
    let scheduled = 0;
    let published = 0;

    const merged = new Map<string, ContentPost>();
    for (const post of backlogApi.posts) merged.set(post.id, post);
    for (const post of postsApi.posts) merged.set(post.id, post);

    const normalizedQuery = searchQuery.trim().toLowerCase();

    for (const post of merged.values()) {
      if (normalizedQuery) {
        const haystack =
          `${post.title ?? ""} ${post.caption} ${post.hashtags.join(" ")}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) continue;
      }
      if (post.status === "proposed") proposed += 1;
      if (post.status === "scheduled" || post.status === "approved") scheduled += 1;
      if (post.status === "published") published += 1;

      if (!post.scheduledAt) {
        if (post.status !== "rejected") unsched.push(post);
        continue;
      }
      const key = localDayKeyOfIso(post.scheduledAt);
      const list = map.get(key) ?? [];
      list.push(post);
      map.set(key, list);
    }

    for (const list of map.values()) {
      list.sort((a, b) =>
        (a.scheduledAt ?? a.createdAt).localeCompare(b.scheduledAt ?? b.createdAt),
      );
    }
    return {
      byDay: map,
      unscheduled: unsched,
      counts: { proposed, scheduled, published },
    };
  }, [backlogApi.posts, postsApi.posts, searchQuery]);

  const monthTitle = useMemo(() => {
    const date = new Date(Date.UTC(year, month - 1, 15));
    return date.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  }, [year, month]);

  const weekTitle = useMemo(() => {
    const first = weekDays[0] ?? weekMonday;
    const last = weekDays[6] ?? weekMonday;
    const fmt = (key: string) =>
      new Date(keyToMs(key)).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    return `${fmt(first)} – ${fmt(last)}`;
  }, [weekDays, weekMonday]);

  const weekdayLabels = useMemo(
    () =>
      WEEKDAY_HEADER_KEYS.map((key) =>
        new Date(keyToMs(key)).toLocaleDateString(undefined, {
          weekday: "short",
          timeZone: "UTC",
        }),
      ),
    [],
  );

  function openNewPost(dayKey: string | null = null) {
    setEditingPost(null);
    setDefaultDateKey(dayKey);
    setSheetOpen(true);
  }

  function openEditPost(post: ContentPost) {
    setEditingPost(post);
    setDefaultDateKey(null);
    setSheetOpen(true);
  }

  async function askBot(prompt: string) {
    try {
      const bots = await rpc.bots.list();
      const target = bots.find((bot) => !bot.archivedAt) ?? bots[0];
      if (!target) {
        navigate("/app");
        return;
      }
      await rpc.threads.send({
        botId: target.id,
        text: prompt,
      });
      navigate(`/app/${encodeURIComponent(target.id)}`);
    } catch {
      navigate("/app");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ChannelsStrip
        channels={channelsApi.channels}
        status={statusQuery.status}
        onConnect={channelsApi.connectWithComposio}
        onDisconnect={channelsApi.disconnect}
      />

      {postsApi.error ? (
        <p className="text-sm text-destructive">{t`Could not load content calendar.`}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-40 text-[22px] leading-7 font-light capitalize tabular-nums text-foreground">
                {viewMode === "month" ? monthTitle : weekTitle}
              </h2>
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-8 rounded-lg"
                  aria-label={viewMode === "month" ? t`Previous month` : t`Previous week`}
                  onClick={() =>
                    viewMode === "month"
                      ? setMonthKey((key) => shiftMonthKey(key, -1))
                      : setWeekMonday((day) => addDays(day, -7))
                  }
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2.5 text-[13px] font-normal"
                  onClick={() => {
                    setMonthKey(currentMonthKey());
                    setWeekMonday(mondayOf(todayKey));
                  }}
                >
                  {t`Today`}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-8 rounded-lg"
                  aria-label={viewMode === "month" ? t`Next month` : t`Next week`}
                  onClick={() =>
                    viewMode === "month"
                      ? setMonthKey((key) => shiftMonthKey(key, 1))
                      : setWeekMonday((day) => addDays(day, 7))
                  }
                >
                  <ChevronRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <fieldset
                aria-label={t`Calendar view`}
                className="m-0 inline-flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-1"
              >
                {(["month", "week"] as const).map((mode) => {
                  const selected = viewMode === mode;
                  return (
                    <Button
                      key={mode}
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={selected}
                      className={cn(
                        "h-7 rounded-full px-3 text-[13px] font-normal",
                        selected
                          ? "bg-panel text-foreground shadow-sm hover:bg-panel"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => setViewMode(mode)}
                    >
                      {mode === "month" ? t`Month` : t`Week`}
                    </Button>
                  );
                })}
              </fieldset>

              <fieldset
                aria-label={t`Filter by platform`}
                className="m-0 inline-flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-1"
              >
                {(["all", "linkedin", "instagram"] as const).map((plat) => {
                  const selected = platformFilter === plat;
                  return (
                    <Button
                      key={plat}
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={selected}
                      className={cn(
                        "h-7 gap-1.5 rounded-full px-3 text-[13px] font-normal",
                        selected
                          ? "bg-panel text-foreground shadow-sm hover:bg-panel"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => setPlatformFilter(plat)}
                    >
                      {plat !== "all" ? (
                        <ConnectorMark
                          name={plat === "instagram" ? "Instagram" : "LinkedIn"}
                          slug={plat}
                          size={14}
                        />
                      ) : null}
                      <span>
                        {plat === "all" ? t`All` : plat === "instagram" ? "Instagram" : "LinkedIn"}
                      </span>
                    </Button>
                  );
                })}
              </fieldset>

              {searchOpen || searchQuery.length > 0 ? (
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    autoFocus
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onBlur={() => {
                      if (!searchQuery) setSearchOpen(false);
                    }}
                    placeholder={t`Search in calendar...`}
                    aria-label={t`Search in calendar...`}
                    className="h-8 w-48 rounded-full border-border/60 bg-background ps-8 pe-3 text-[13px]"
                  />
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t`Search in calendar...`}
                  onClick={() => setSearchOpen(true)}
                  className="size-8 rounded-full text-muted-foreground hover:text-foreground"
                >
                  <Search aria-hidden="true" className="size-4" />
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8"
                onClick={() =>
                  void askBot(
                    t`Plan this week's B2B content calendar for Instagram and LinkedIn using our brand voice.`,
                  )
                }
              >
                <MessageSquare aria-hidden="true" className="size-3.5" />
                <span>{t`Ask bot`}</span>
              </Button>

              <Button type="button" size="sm" className="h-8" onClick={() => openNewPost(null)}>
                <Plus aria-hidden="true" className="size-3.5" />
                <span>{t`New post`}</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
                <SubtleNumber value={counts.proposed} className="font-medium text-foreground" />{" "}
                {t`proposed`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
                <SubtleNumber value={counts.scheduled} className="font-medium text-foreground" />{" "}
                {t`scheduled`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                <SubtleNumber value={counts.published} className="font-medium text-foreground" />{" "}
                {t`published`}
              </span>
            </div>
            {unscheduled.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setSidebarOpen((open) => !open)}
                className="gap-1.5 text-[12px] text-muted-foreground hover:text-foreground"
              >
                {sidebarOpen ? (
                  <PanelRightClose aria-hidden="true" className="size-3.5" />
                ) : (
                  <PanelRightOpen aria-hidden="true" className="size-3.5" />
                )}
                <span>{t`Unscheduled & drafts`}</span>
                <SubtleNumber value={unscheduled.length} className="font-medium text-foreground" />
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
            <div className="ui-card min-w-0 flex-1 overflow-hidden rounded-[14px]">
              {viewMode === "month" ? (
                <>
                  <div className="grid grid-cols-7 border-b border-border/60">
                    {weekdayLabels.map((label) => (
                      <div
                        key={label}
                        className="border-e border-border/60 px-2.5 py-2 text-[12px] font-medium text-muted-foreground last:border-e-0"
                      >
                        {label}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {cells.map((cell, idx) => {
                      const dayPosts = byDay.get(cell.key) ?? [];
                      const isToday = cell.key === todayKey;
                      const overflow = dayPosts.length - MAX_MONTH_EVENTS;
                      return (
                        <div
                          key={cell.key}
                          className={cn(
                            "group relative flex min-h-[120px] min-w-0 flex-col gap-1 border-e border-b border-border/60 p-2 transition-colors nth-[7n]:border-e-0",
                            idx >= cells.length - 7 && "border-b-0",
                            !cell.inMonth && "text-muted-foreground/50",
                            cell.inMonth && dayPosts.length === 0 && "agenda-empty",
                            isToday && "bg-primary/[0.04]",
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span
                              className={cn(
                                "inline-flex size-6 items-center justify-center rounded-full text-[13px] tabular-nums",
                                isToday
                                  ? "bg-primary font-medium text-primary-foreground"
                                  : cell.inMonth
                                    ? "font-normal text-foreground"
                                    : "font-normal text-muted-foreground/50",
                              )}
                            >
                              {cell.day}
                            </span>
                            <button
                              type="button"
                              aria-label={t`New post on ${cell.key}`}
                              onClick={() => openNewPost(cell.key)}
                              className="focus-brand grid size-6 place-items-center rounded-full text-muted-foreground opacity-0 transition-[opacity,background-color] duration-[120ms] hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
                            >
                              <Plus aria-hidden="true" className="size-3.5" />
                            </button>
                          </div>

                          <ul className="flex flex-col gap-1">
                            {dayPosts.slice(0, MAX_MONTH_EVENTS).map((post) => (
                              <li key={post.id}>
                                <CalendarEventCard post={post} onClick={() => openEditPost(post)} />
                              </li>
                            ))}
                          </ul>

                          {overflow > 0 ? (
                            <Popover>
                              <PopoverTrigger className="focus-brand mt-0.5 self-start rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
                                +{overflow}
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-64 gap-1.5 p-2">
                                <div className="px-1 pb-1 text-[12px] font-medium text-muted-foreground tabular-nums">
                                  {cell.key}
                                </div>
                                <ul className="flex flex-col gap-1">
                                  {dayPosts.map((post) => (
                                    <li key={post.id}>
                                      <CalendarEventCard
                                        post={post}
                                        onClick={() => openEditPost(post)}
                                      />
                                    </li>
                                  ))}
                                </ul>
                              </PopoverContent>
                            </Popover>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[40rem]">
                    <div className="flex border-b border-border/60">
                      <div className="w-12 shrink-0 border-e border-border/60" />
                      {weekDays.map((key) => {
                        const isToday = key === todayKey;
                        const weekday = new Date(keyToMs(key)).toLocaleDateString(undefined, {
                          weekday: "short",
                          timeZone: "UTC",
                        });
                        return (
                          <div
                            key={key}
                            className="group flex min-w-0 flex-1 items-center justify-between border-e border-border/60 px-2 py-2 last:border-e-0"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12px] font-medium text-muted-foreground">
                                {weekday}
                              </span>
                              <span
                                className={cn(
                                  "inline-flex size-6 items-center justify-center rounded-full text-[13px] tabular-nums",
                                  isToday
                                    ? "bg-primary font-medium text-primary-foreground"
                                    : "text-foreground",
                                )}
                              >
                                {Number(key.slice(8))}
                              </span>
                            </div>
                            <button
                              type="button"
                              aria-label={t`New post on ${key}`}
                              onClick={() => openNewPost(key)}
                              className="focus-brand grid size-6 place-items-center rounded-full text-muted-foreground opacity-0 transition-[opacity,background-color] duration-[120ms] hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
                            >
                              <Plus aria-hidden="true" className="size-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="rk-scroll flex max-h-[560px] overflow-y-auto">
                      <div className="w-12 shrink-0 border-e border-border/60">
                        {HOURS_24.map((hour) => (
                          <div
                            key={hour}
                            className="border-b border-border/40 px-1.5 pt-1 text-end text-[11px] text-muted-foreground tabular-nums last:border-b-0"
                            style={{ height: `${HOUR_HEIGHT}px` }}
                          >
                            {hour}
                          </div>
                        ))}
                      </div>
                      {weekDays.map((key) => {
                        const dayPosts = byDay.get(key) ?? [];
                        const isToday = key === todayKey;
                        return (
                          <div
                            key={key}
                            className={cn(
                              "relative min-w-0 flex-1 border-e border-border/60 last:border-e-0",
                              dayPosts.length === 0 && "agenda-empty",
                              isToday && "bg-foreground/[0.02]",
                            )}
                          >
                            {HOURS_24.map((hour) => (
                              <div
                                key={hour}
                                className="border-b border-border/40 last:border-b-0"
                                style={{ height: `${HOUR_HEIGHT}px` }}
                              />
                            ))}
                            <CurrentTimeIndicator dayKey={key} todayKey={todayKey} />
                            {dayPosts.map((post) => {
                              const top = post.scheduledAt ? localTopOfIso(post.scheduledAt) : 8;
                              return (
                                <div
                                  key={post.id}
                                  className="absolute inset-x-1 z-[5]"
                                  style={{ top: `${Math.max(2, top)}px` }}
                                >
                                  <CalendarEventCard
                                    post={post}
                                    onClick={() => openEditPost(post)}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {unscheduled.length > 0 && sidebarOpen ? (
              <aside
                aria-label={t`Unscheduled posts`}
                className="t-panel-reveal w-full shrink-0 xl:w-[280px]"
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  <h3 className="label-brand">{t`Unscheduled & drafts`}</h3>
                  <SubtleNumber
                    value={unscheduled.length}
                    className="text-[12px] text-muted-foreground"
                  />
                </div>
                <ul className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60 bg-card">
                  {unscheduled.map((post) => (
                    <li key={post.id}>
                      <button
                        type="button"
                        onClick={() => openEditPost(post)}
                        className="focus-brand flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-start transition-colors hover:bg-foreground/[0.03]"
                      >
                        <PlatformMark platform={post.platform} size={14} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-foreground">
                            {post.title || post.caption}
                          </div>
                          {post.proposedByBotName ? (
                            <div className="truncate text-[11px] text-muted-foreground">
                              {post.proposedByBotName}
                            </div>
                          ) : null}
                        </div>
                        <PostStatusBadge status={post.status} className="shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              </aside>
            ) : null}
          </div>
        </div>
      )}

      <PostComposerSheet
        open={sheetOpen}
        post={editingPost}
        defaultDateKey={defaultDateKey}
        channels={channelsApi.channels}
        busy={postsApi.busy}
        onOpenChange={setSheetOpen}
        onCreate={postsApi.createPost}
        onUpdate={postsApi.updatePost}
        onApprove={postsApi.approvePost}
        onReject={postsApi.rejectPost}
        onDuplicate={postsApi.duplicatePost}
        onVerify={postsApi.verifyPost}
        onDelete={postsApi.deletePost}
        onAskBot={(prompt) => void askBot(prompt)}
      />
    </div>
  );
}
