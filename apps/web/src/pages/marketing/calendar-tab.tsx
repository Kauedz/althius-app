import type { ContentPost, MarketingPostPlatform, MarketingPostStatus } from "@althius/contracts";
import { Button, cn, Input } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight, MessageSquare, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SubtleNumber } from "../../components/SubtleNumber";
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
import { PlatformMark, PostStatusBadge } from "./post-status-badge";

const WEEKDAY_HEADER_KEYS = [
  "2026-01-05",
  "2026-01-06",
  "2026-01-07",
  "2026-01-08",
  "2026-01-09",
  "2026-01-10",
  "2026-01-11",
];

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

function statusDotClass(status: MarketingPostStatus): string {
  if (status === "published") return "bg-success";
  if (status === "scheduled" || status === "approved") return "bg-primary";
  if (status === "proposed" || status === "publishing" || status === "uncertain")
    return "bg-warning";
  if (status === "failed" || status === "rejected") return "bg-destructive";
  return "bg-muted-foreground";
}

function CalendarEventCard({ post, onClick }: { post: ContentPost; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full flex-col gap-1 rounded-lg border border-border bg-card p-2 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn("size-1.5 shrink-0 rounded-full", statusDotClass(post.status))}
          />
          <PlatformMark platform={post.platform} />
          {post.scheduledAt ? (
            <span className="truncate text-[10px] font-medium tracking-wide text-muted-foreground uppercase tabular-nums">
              {localClockOfIso(post.scheduledAt)}
            </span>
          ) : null}
        </span>
        <PostStatusBadge status={post.status} className="shrink-0 px-1 py-0 text-[10px]" />
      </div>
      <span className="line-clamp-2 text-xs font-semibold text-foreground">
        {post.title || post.caption}
      </span>
    </button>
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
    <div className="flex flex-col gap-5">
      <ChannelsStrip
        channels={channelsApi.channels}
        status={statusQuery.status}
        onConnect={channelsApi.connectWithComposio}
        onDisconnect={channelsApi.disconnect}
      />

      {postsApi.error ? (
        <p className="text-sm text-destructive">{t`Could not load content calendar.`}</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-44">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t`Search in calendar...`}
                  aria-label={t`Search in calendar...`}
                  className="h-8 bg-background pl-8 text-xs"
                />
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-3 text-xs"
                onClick={() => {
                  setMonthKey(currentMonthKey());
                  setWeekMonday(mondayOf(todayKey));
                }}
              >
                {t`Today`}
              </Button>

              <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7"
                  aria-label={viewMode === "month" ? t`Previous month` : t`Previous week`}
                  onClick={() =>
                    viewMode === "month"
                      ? setMonthKey((key) => shiftMonthKey(key, -1))
                      : setWeekMonday((day) => addDays(day, -7))
                  }
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                </Button>
                <span className="min-w-32 px-2 text-center text-xs font-medium capitalize tabular-nums">
                  {viewMode === "month" ? monthTitle : weekTitle}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7"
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
                className="m-0 flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5"
              >
                {(["month", "week"] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    variant={viewMode === mode ? "secondary" : "ghost"}
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setViewMode(mode)}
                  >
                    {mode === "month" ? t`Month` : t`Week`}
                  </Button>
                ))}
              </fieldset>

              <fieldset
                aria-label={t`Filter by platform`}
                className="m-0 flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5"
              >
                {(["all", "instagram", "linkedin"] as const).map((plat) => (
                  <Button
                    key={plat}
                    type="button"
                    variant={platformFilter === plat ? "secondary" : "ghost"}
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setPlatformFilter(plat)}
                  >
                    {plat === "all" ? t`All` : plat === "instagram" ? "Instagram" : "LinkedIn"}
                  </Button>
                ))}
              </fieldset>

              <div className="hidden items-center gap-2.5 px-1 text-xs text-muted-foreground xl:flex">
                <span>
                  <SubtleNumber value={counts.proposed} className="font-semibold text-foreground" />{" "}
                  {t`proposed`}
                </span>
                <span>
                  <SubtleNumber
                    value={counts.scheduled}
                    className="font-semibold text-foreground"
                  />{" "}
                  {t`scheduled`}
                </span>
                <span>
                  <SubtleNumber
                    value={counts.published}
                    className="font-semibold text-foreground"
                  />{" "}
                  {t`published`}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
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

          {viewMode === "month" ? (
            <>
              <div className="grid grid-cols-7 border-b border-border bg-muted/30">
                {weekdayLabels.map((label) => (
                  <div
                    key={label}
                    className="border-r border-border px-2.5 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase last:border-r-0"
                  >
                    {label}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-border">
                {cells.map((cell) => {
                  const dayPosts = byDay.get(cell.key) ?? [];
                  const isToday = cell.key === todayKey;
                  return (
                    <div
                      key={cell.key}
                      className={cn(
                        "group relative flex min-h-32 min-w-0 flex-col gap-1.5 p-2 transition-colors",
                        !cell.inMonth && "bg-muted/20 text-muted-foreground/60",
                        cell.inMonth && dayPosts.length === 0 && "agenda-empty",
                        isToday && "bg-muted/30",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={cn(
                            "inline-flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                            isToday && "bg-foreground font-semibold text-background",
                          )}
                        >
                          {cell.day}
                        </span>
                        <button
                          type="button"
                          aria-label={t`New post on ${cell.key}`}
                          onClick={() => openNewPost(cell.key)}
                          className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-hover:opacity-100"
                        >
                          <Plus aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>

                      <ul className="flex flex-col gap-1.5">
                        {dayPosts.map((post) => (
                          <li key={post.id}>
                            <CalendarEventCard post={post} onClick={() => openEditPost(post)} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[56rem] grid-cols-7 divide-x divide-border">
                {weekDays.map((key) => {
                  const dayPosts = byDay.get(key) ?? [];
                  const isToday = key === todayKey;
                  const weekday = new Date(keyToMs(key)).toLocaleDateString(undefined, {
                    weekday: "short",
                    timeZone: "UTC",
                  });
                  return (
                    <div
                      key={key}
                      className={cn(
                        "group flex min-h-72 flex-col",
                        dayPosts.length === 0 && "agenda-empty",
                        isToday && "bg-muted/30",
                      )}
                    >
                      <div className="flex items-center justify-between border-b border-border bg-background px-2.5 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                            {weekday}
                          </span>
                          <span
                            className={cn(
                              "inline-flex size-5 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                              isToday ? "bg-foreground text-background" : "text-foreground",
                            )}
                          >
                            {Number(key.slice(8))}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={t`New post on ${key}`}
                          onClick={() => openNewPost(key)}
                          className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-hover:opacity-100"
                        >
                          <Plus aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                      <ul className="flex flex-1 flex-col gap-1.5 p-2">
                        {dayPosts.map((post) => (
                          <li key={post.id}>
                            <CalendarEventCard post={post} onClick={() => openEditPost(post)} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {unscheduled.length > 0 ? (
        <section aria-label={t`Unscheduled posts`} className="flex flex-col gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t`Unscheduled & drafts`}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unscheduled.map((post) => (
              <li key={post.id}>
                <button
                  type="button"
                  onClick={() => openEditPost(post)}
                  className="flex w-full flex-col gap-2 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <PlatformMark platform={post.platform} />
                    <PostStatusBadge status={post.status} />
                  </div>
                  <p className="line-clamp-2 text-sm font-medium text-foreground">
                    {post.title || post.caption}
                  </p>
                  {post.proposedByBotName ? (
                    <span className="text-[11px] text-muted-foreground">
                      {post.proposedByBotName}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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
        onAskBot={(prompt) => void askBot(prompt)}
      />
    </div>
  );
}
