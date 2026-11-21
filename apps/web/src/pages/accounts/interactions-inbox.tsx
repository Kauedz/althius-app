import type { Contact, Interaction, InteractionChannel } from "@althius/contracts";
import { Button, cn, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight, Inbox, PhoneIncoming, Plus, Search, X } from "lucide-react";
import type { CSSProperties } from "react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { addressText, inferredChannel, replyTargets } from "../../lib/accounts/contact-links";
import { ChannelMark } from "../sequences/channel-mark";
import { ContactAvatar } from "./contact-avatar";
import { ReplyAction } from "./reply-action";
import { VoiceNote } from "./voice-note";
import { WatchButton } from "./watch-button";

export type InboxChannel = "email" | "linkedin" | "whatsapp";

export interface InboxThread {
  id: string;
  dayKey: string;
  dayDate: Date;
  contactId: string | null;
  contact: Contact | undefined;
  channel: InboxChannel;
  latestAt: string;
  messages: Interaction[];
  preview: string;
}

const CHANNELS: readonly InboxChannel[] = ["email", "linkedin", "whatsapp"];

/** What the person sent: a reply, or a call they made, which the bridge records with no author. */
const isInbound = (item: Interaction) =>
  item.kind === "email_received" ||
  item.kind === "message_received" ||
  (item.kind === "call" && item.origin === "bridge" && !item.author);

const toInboxChannel = (
  interaction: Interaction,
  contact: Contact | undefined,
): InboxChannel | null => {
  const raw = interaction.channel ?? inferredChannel(interaction.kind, contact);
  return raw === "email" || raw === "linkedin" || raw === "whatsapp" ? raw : null;
};

const localDayKey = (iso: string) => {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const clockLabel = (iso: string, locale?: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

/**
 * Groups what the lead sent (replies, and calls through the bridge) across Email, LinkedIn, and WhatsApp by
 * `(day, contact, channel)`, newest first inside the day, and orders the threads newest first.
 */
export function buildInboxThreads(
  interactions: readonly Interaction[],
  contacts: readonly Contact[],
): InboxThread[] {
  const byContactId = new Map(contacts.map((c) => [c.id, c]));
  const buckets = new Map<string, InboxThread>();

  for (const item of interactions) {
    if (!isInbound(item)) continue;
    const contact = item.contactId ? byContactId.get(item.contactId) : undefined;
    const channel = toInboxChannel(item, contact);
    if (!channel) continue;

    const dayKey = localDayKey(item.occurredAt);
    const contactKey = item.contactId ?? "__none__";
    const id = `${dayKey}:${contactKey}:${channel}`;

    let bucket = buckets.get(id);
    if (!bucket) {
      const occurred = new Date(item.occurredAt);
      bucket = {
        id,
        dayKey,
        dayDate: new Date(occurred.getFullYear(), occurred.getMonth(), occurred.getDate(), 12),
        contactId: item.contactId ?? null,
        contact,
        channel,
        latestAt: item.occurredAt,
        messages: [],
        preview: "",
      };
      buckets.set(id, bucket);
    }
    bucket.messages.push(item);
  }

  const out: InboxThread[] = [];
  for (const thread of buckets.values()) {
    thread.messages.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
    const last = thread.messages[0];
    thread.latestAt = last?.occurredAt ?? thread.latestAt;
    thread.preview = (last?.note ?? "").replace(/\s+/g, " ").trim();
    out.push(thread);
  }

  out.sort((a, b) => Date.parse(b.latestAt) - Date.parse(a.latestAt));
  return out;
}

function useDayText() {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  return (dayDate: Date) => {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
    const same = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (same(dayDate, today)) return t`Today`;
    if (same(dayDate, yesterday)) return t`Yesterday`;
    return dayDate.toLocaleDateString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...(dayDate.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    });
  };
}

function useChannelLabels() {
  const { t } = useLingui();
  return {
    channel: (ch: InboxChannel) =>
      ch === "email" ? t`Email` : ch === "linkedin" ? t`LinkedIn` : t`WhatsApp`,
    reply: (ch: InboxChannel) =>
      ch === "email"
        ? t`Reply by email`
        : ch === "linkedin"
          ? t`Reply on LinkedIn`
          : t`Reply on WhatsApp`,
  };
}

/**
 * Split-pane replies inbox modeled on the `square-ui` email template, showing only inbound lead
 * replies across Email, LinkedIn, and WhatsApp grouped by day, person, and channel.
 */
export function InteractionsInbox({
  interactions,
  contacts,
  archived,
  gmail = false,
  sources = [],
  initialContactId = null,
  pickerOpenFor,
  watching,
  onWatch,
  onOpenRecord,
}: {
  interactions: readonly Interaction[];
  contacts: readonly Contact[];
  archived: boolean;
  gmail?: boolean;
  sources?: readonly { name: string; slug: string }[];
  initialContactId?: string | null;
  pickerOpenFor?: string;
  /** Whether the person hears when each contact replies, and the way to change it. */
  watching?: ReadonlyMap<string, boolean>;
  onWatch?: (contactId: string, watching: boolean) => void;
  onOpenRecord?: (activeContactId: string | null) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  const formatDay = useDayText();
  const labels = useChannelLabels();

  const allThreads = useMemo(
    () => buildInboxThreads(interactions, contacts),
    [interactions, contacts],
  );

  const [channelFilter, setChannelFilter] = useState<InboxChannel | "all">("all");
  const [contactFilter, setContactFilter] = useState<string | null>(initialContactId);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(allThreads[0]?.id ?? null);

  const activeContactFilter = useMemo(() => {
    if (!contactFilter) return null;
    if (contactFilter === "__none__") {
      return allThreads.some((th) => th.contactId === null) ? contactFilter : null;
    }
    return allThreads.some((th) => th.contactId === contactFilter) ? contactFilter : null;
  }, [contactFilter, allThreads]);

  const channelCounts = useMemo(() => {
    const counts = new Map<InboxChannel, number>();
    for (const th of allThreads) {
      if (activeContactFilter === "__none__" && th.contactId !== null) continue;
      if (
        activeContactFilter &&
        activeContactFilter !== "__none__" &&
        th.contactId !== activeContactFilter
      ) {
        continue;
      }
      counts.set(th.channel, (counts.get(th.channel) ?? 0) + 1);
    }
    return counts;
  }, [allThreads, activeContactFilter]);

  const contactOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let unnamed = 0;
    for (const th of allThreads) {
      if (th.contactId) counts.set(th.contactId, (counts.get(th.contactId) ?? 0) + 1);
      else unnamed += 1;
    }
    const list = contacts
      .filter((c) => counts.has(c.id))
      .map((c) => ({ id: c.id, contact: c, count: counts.get(c.id) ?? 0 }));
    return { list, unnamed };
  }, [allThreads, contacts]);

  const visibleThreads = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allThreads.filter((th) => {
      if (channelFilter !== "all" && th.channel !== channelFilter) return false;
      if (activeContactFilter === "__none__" && th.contactId !== null) return false;
      if (
        activeContactFilter &&
        activeContactFilter !== "__none__" &&
        th.contactId !== activeContactFilter
      ) {
        return false;
      }
      if (!needle) return true;
      const name = th.contact?.name.toLowerCase() ?? "";
      const role = th.contact?.role?.toLowerCase() ?? "";
      if (name.includes(needle) || role.includes(needle)) return true;
      return th.messages.some((m) => (m.note ?? "").toLowerCase().includes(needle));
    });
  }, [allThreads, channelFilter, activeContactFilter, search]);

  useEffect(() => {
    if (visibleThreads.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !visibleThreads.some((th) => th.id === selectedId)) {
      setSelectedId(visibleThreads[0]?.id ?? null);
    }
  }, [visibleThreads, selectedId]);

  const selectedIndex = useMemo(
    () => (selectedId ? visibleThreads.findIndex((th) => th.id === selectedId) : -1),
    [visibleThreads, selectedId],
  );
  const selectedThread = selectedIndex >= 0 ? visibleThreads[selectedIndex] : undefined;

  // The same contact on the same channel up to the selected day, newest first, so the latest message is the first
  // thing read and older days are a scroll down away.
  const history = useMemo(() => {
    if (!selectedThread) return [];
    return allThreads
      .filter(
        (th) =>
          th.contactId === selectedThread.contactId &&
          th.channel === selectedThread.channel &&
          th.dayKey <= selectedThread.dayKey,
      )
      .sort((a, b) => b.dayKey.localeCompare(a.dayKey));
  }, [allThreads, selectedThread]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Another conversation opens at its top, on its latest message; a message arriving leaves the reader where they are.
  const selectedThreadId = selectedThread?.id;
  useLayoutEffect(() => {
    if (selectedThreadId && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [selectedThreadId]);

  const hasFilters =
    channelFilter !== "all" || activeContactFilter !== null || search.trim().length > 0;

  const replyTarget = useMemo(() => {
    if (!selectedThread || !selectedThread.contact) return null;
    const latest = selectedThread.messages[0];
    if (!latest) return null;
    return replyTargets(
      latest.kind,
      selectedThread.channel,
      selectedThread.contact,
      latest.address,
    );
  }, [selectedThread]);

  const usedAddress = useMemo(() => {
    if (!selectedThread) return null;
    const latest = selectedThread.messages[0];
    return latest?.address ? addressText(selectedThread.channel, latest.address) : null;
  }, [selectedThread]);

  const showContactBar = contactOptions.list.length + (contactOptions.unnamed > 0 ? 1 : 0) > 1;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
      {/* Top channel bar modeled on square-ui EmailsHorizontalNav */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-2.5">
        <div
          role="tablist"
          aria-label={t`Filter replies by channel`}
          className="flex flex-wrap items-center gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channelFilter === "all"}
            onClick={() => setChannelFilter("all")}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              channelFilter === "all"
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Inbox className="size-3.5" aria-hidden="true" />
            <span>
              <Trans>All</Trans>
            </span>
            <span className="tabular-nums opacity-70">{allThreads.length}</span>
          </button>

          {CHANNELS.map((ch) => {
            const count = channelCounts.get(ch) ?? 0;
            const active = channelFilter === ch;
            return (
              <button
                key={ch}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChannelFilter(ch)}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <ChannelMark channel={ch} size={14} />
                <span>{labels.channel(ch)}</span>
                <span className="tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sources.length > 0 ? (
            <div className="hidden items-center gap-2 border-r border-border pr-2 sm:flex">
              {sources.map((src) => (
                <span
                  key={src.slug}
                  data-testid="inbox-source"
                  className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"
                >
                  <ConnectorMark name={src.name} slug={src.slug} size={16} />
                  <span>{src.name}</span>
                </span>
              ))}
            </div>
          ) : null}

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t`Search replies...`}
              aria-label={t`Search replies`}
              className="h-8 w-44 pl-8 text-xs sm:w-52"
            />
            {search ? (
              <button
                type="button"
                aria-label={t`Clear search`}
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {!archived && onOpenRecord ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() =>
                onOpenRecord(
                  activeContactFilter && activeContactFilter !== "__none__"
                    ? activeContactFilter
                    : null,
                )
              }
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <Trans>Record</Trans>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Contact strip when multiple leads inside the account replied */}
      {showContactBar ? (
        <fieldset
          aria-label={t`Filter replies by contact`}
          className="m-0 flex flex-wrap items-center gap-1.5 border-0 border-b border-border bg-muted/25 px-4 py-2"
        >
          <button
            type="button"
            aria-pressed={activeContactFilter === null}
            onClick={() => setContactFilter(null)}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              activeContactFilter === null
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            <Trans>Everyone</Trans>
          </button>
          {contactOptions.list.map(({ id, contact, count }) => {
            const active = activeContactFilter === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setContactFilter(id)}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <ContactAvatar name={contact.name} photo={contact.photo} />
                <span className="truncate">{contact.name}</span>
                <span className="tabular-nums opacity-65">{count}</span>
              </button>
            );
          })}
          {contactOptions.unnamed > 0 ? (
            <button
              type="button"
              aria-pressed={activeContactFilter === "__none__"}
              onClick={() => setContactFilter("__none__")}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                activeContactFilter === "__none__"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <Trans>No contact</Trans>
              <span className="tabular-nums opacity-65">{contactOptions.unnamed}</span>
            </button>
          ) : null}
        </fieldset>
      ) : null}

      {/* Split pane body modeled on square-ui EmailList + EmailDetail */}
      {visibleThreads.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <Inbox className="size-7 text-muted-foreground/60" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">
            {hasFilters ? (
              <Trans>No replies match these filters</Trans>
            ) : (
              <Trans>No replies received yet</Trans>
            )}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {hasFilters ? (
              <Trans>Try another channel, contact, or search term.</Trans>
            ) : (
              <Trans>
                Messages received from leads across email, LinkedIn, and WhatsApp appear here by
                day.
              </Trans>
            )}
          </p>
          {hasFilters ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-1 h-7 text-xs"
              onClick={() => {
                setChannelFilter("all");
                setContactFilter(null);
                setSearch("");
              }}
            >
              <Trans>Reset filters</Trans>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid min-h-[400px] grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Left thread list (grouped by day + lead + channel) */}
          <div className="flex flex-col border-b border-border lg:border-r lg:border-b-0">
            <div className="flex items-center justify-between border-b border-border bg-muted/20 px-3.5 py-2 text-[11px] font-medium text-muted-foreground">
              <span>
                <Trans>Conversations</Trans>
              </span>
              <span className="tabular-nums">{visibleThreads.length}</span>
            </div>
            <div
              role="listbox"
              aria-label={t`Lead reply threads`}
              className="max-h-[480px] divide-y divide-border overflow-y-auto"
            >
              {visibleThreads.map((thread, idx) => {
                const selected = thread.id === selectedThread?.id;
                const personName = thread.contact?.name ?? t`Unknown contact`;
                const msgCount = thread.messages.length;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-testid="inbox-thread"
                    data-channel={thread.channel}
                    data-contact={thread.contactId ?? ""}
                    style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                    onClick={() => setSelectedId(thread.id)}
                    className={cn(
                      "rb-stagger-item flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                      selected ? "bg-muted/70" : "hover:bg-muted/35",
                    )}
                  >
                    <ContactAvatar name={personName} photo={thread.contact?.photo} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-foreground">
                            {personName}
                          </span>
                          <span className="shrink-0" title={labels.channel(thread.channel)}>
                            <ChannelMark channel={thread.channel} size={13} />
                          </span>
                        </div>
                        <time
                          dateTime={thread.latestAt}
                          className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
                        >
                          {formatDay(thread.dayDate)} · {clockLabel(thread.latestAt, locale)}
                        </time>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {thread.preview ||
                            (thread.messages[0]?.kind === "call"
                              ? t`Incoming call`
                              : thread.messages[0]?.audio
                                ? t`Voice message`
                                : t`Empty message`)}
                        </p>
                        {msgCount > 1 ? (
                          <span className="shrink-0 rounded-full border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                            {msgCount}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right detail pane (all inbound messages from that day + lead + channel) */}
          <div className="flex min-w-0 flex-col bg-background/40">
            {selectedThread ? (
              <div key={selectedThread.id} className="t-panel-reveal flex flex-1 flex-col">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ContactAvatar
                      name={selectedThread.contact?.name ?? t`Unknown contact`}
                      photo={selectedThread.contact?.photo}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-medium text-foreground">
                          {selectedThread.contact?.name ?? t`Unknown contact`}
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                          <ChannelMark channel={selectedThread.channel} size={12} />
                          <span>{labels.channel(selectedThread.channel)}</span>
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {[
                          selectedThread.contact?.role,
                          usedAddress,
                          formatDay(selectedThread.dayDate),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {onWatch && selectedThread.contactId && !archived ? (
                      <WatchButton
                        watching={watching?.get(selectedThread.contactId) ?? false}
                        onChange={(next) => onWatch(selectedThread.contactId as string, next)}
                      />
                    ) : null}
                    {replyTarget ? (
                      <ReplyAction
                        channel={replyTarget.channel}
                        options={replyTarget.options}
                        used={replyTarget.used}
                        label={labels.reply(selectedThread.channel)}
                        variant="outline"
                        gmail={gmail}
                        {...(pickerOpenFor &&
                        selectedThread.messages.some((m) => m.id === pickerOpenFor)
                          ? { defaultOpen: true }
                          : {})}
                      />
                    ) : null}

                    {visibleThreads.length > 1 ? (
                      <div className="flex items-center gap-1 border-l border-border pl-2">
                        <span className="px-1 text-[11px] text-muted-foreground tabular-nums">
                          {selectedIndex + 1} / {visibleThreads.length}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0"
                          aria-label={t`Previous conversation`}
                          disabled={selectedIndex <= 0}
                          onClick={() => {
                            const prev = visibleThreads[selectedIndex - 1];
                            if (prev) setSelectedId(prev.id);
                          }}
                        >
                          <ChevronLeft className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0"
                          aria-label={t`Next conversation`}
                          disabled={selectedIndex >= visibleThreads.length - 1}
                          onClick={() => {
                            const next = visibleThreads[selectedIndex + 1];
                            if (next) setSelectedId(next.id);
                          }}
                        >
                          <ChevronRight className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div
                  ref={scrollRef}
                  data-testid="inbox-conversation"
                  className="max-h-[420px] flex-1 space-y-3 overflow-y-auto p-4"
                >
                  {history.map((day) => (
                    <Fragment key={day.id}>
                      <div
                        data-testid="inbox-day-separator"
                        className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground"
                      >
                        <span className="h-px flex-1 bg-border" />
                        <span>{formatDay(day.dayDate)}</span>
                        <span className="h-px flex-1 bg-border" />
                      </div>

                      <ul
                        className="space-y-2.5"
                        data-testid={
                          day.id === selectedThread.id ? "inbox-messages" : "inbox-messages-older"
                        }
                      >
                        {day.messages.map((msg) => {
                          const sender = selectedThread.contact?.name ?? t`Lead`;
                          const addr = msg.address
                            ? addressText(selectedThread.channel, msg.address)
                            : null;
                          return (
                            <li
                              key={msg.id}
                              data-testid="inbox-message"
                              className="rounded-lg border border-border bg-card px-3.5 py-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-foreground">{sender}</span>
                                  {addr ? (
                                    <span className="text-[11px] text-muted-foreground">
                                      · {addr}
                                    </span>
                                  ) : null}
                                  {msg.origin === "manual" ? (
                                    <span className="text-[11px] text-muted-foreground">
                                      · <Trans>Recorded by hand</Trans>
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex items-center gap-2">
                                  <time
                                    dateTime={msg.occurredAt}
                                    className="text-muted-foreground tabular-nums"
                                  >
                                    {clockLabel(msg.occurredAt, locale)}
                                  </time>
                                </div>
                              </div>
                              {msg.kind === "call" ? (
                                <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-foreground/95">
                                  <PhoneIncoming size={14} strokeWidth={1.8} aria-hidden="true" />
                                  <Trans>Incoming call</Trans>
                                </p>
                              ) : msg.audio ? (
                                <>
                                  <VoiceNote
                                    interactionId={msg.id}
                                    durationMs={msg.audio.durationMs}
                                  />
                                  {msg.note ? (
                                    <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                      {msg.note}
                                    </p>
                                  ) : null}
                                </>
                              ) : (
                                <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/95">
                                  {msg.note}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </Fragment>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
