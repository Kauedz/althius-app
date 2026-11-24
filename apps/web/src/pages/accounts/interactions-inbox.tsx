import type {
  Account,
  AssignInboxThreadInput,
  Contact,
  InboxChannel,
  InboxThreadState,
  Interaction,
  MarkInboxThreadReadInput,
  PendingApproval,
  SenderAccount,
  SendInboxReplyInput,
  Sequence,
} from "@althius/contracts";
import { Button, cn, Input, NativeSelect, NativeSelectOption, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  ArrowUpRight,
  Building2,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Inbox,
  MailOpen,
  PhoneIncoming,
  Plus,
  Search,
  Send,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import type { CSSProperties, FormEvent } from "react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import {
  addressesOn,
  addressText,
  inferredChannel,
  replyTargets,
  sameAddress,
} from "../../lib/accounts/contact-links";
import { useAccountInteractions, useAccounts } from "../../lib/accounts/use-accounts";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import { usePendingApprovals } from "../../lib/approvals/use-pending-approvals";
import { INBOX_ENABLED } from "../../lib/features";
import { useSenderAccounts } from "../../lib/sequences/use-sender-accounts";
import { useSequences } from "../../lib/sequences/use-sequences";
import { ChannelMark } from "../sequences/channel-mark";
import { type CallIntelligenceActions, CallIntelligenceCard } from "./call-intelligence";
import { ContactAvatar } from "./contact-avatar";
import { ReplyAction } from "./reply-action";
import { VoiceNote } from "./voice-note";
import { WatchButton } from "./watch-button";

export type { InboxChannel } from "@althius/contracts";

export interface InboxDayGroup {
  id: string;
  dayKey: string;
  dayDate: Date;
  messages: Interaction[];
}

export interface InboxThread {
  id: string;
  accountId: string;
  accountName: string | null;
  dayKey: string;
  dayDate: Date;
  contactId: string | null;
  contact: Contact | undefined;
  channel: InboxChannel;
  latestAt: string;
  latestInboundAt: string | null;
  messages: Interaction[];
  dayGroups: InboxDayGroup[];
  preview: string;
  unread: boolean;
  needsReply: boolean;
  assignedUserId: string | null;
  assignedUserName: string | null;
}

const CHANNELS: readonly InboxChannel[] = ["email", "linkedin", "whatsapp"];

/** What the person sent: a reply, or a call they made, which the bridge records with no author. */
export const isInbound = (item: Interaction) =>
  item.kind === "email_received" ||
  item.kind === "message_received" ||
  (item.kind === "call" && item.origin === "bridge" && !item.author);

export const isOutboundMessage = (item: Interaction) =>
  item.kind === "email_sent" || item.kind === "message_sent";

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

export interface BuildInboxThreadsOptions {
  accounts?: readonly Pick<Account, "id" | "name">[];
  threadStates?: readonly InboxThreadState[];
  includeOutboundThreads?: boolean;
  activeThreadKeys?: ReadonlySet<string>;
  /** Enables commercial inbox grouping across days and outbound messages (Hub). Off on AccountPage. */
  commercial?: boolean;
}

/**
 * Groups conversations across Email, LinkedIn, and WhatsApp by `(account, contact, channel)`,
 * ordering messages newest first (with day groups inside each thread) and threads newest first.
 */
export function buildInboxThreads(
  interactions: readonly Interaction[],
  contacts: readonly Contact[],
  options: BuildInboxThreadsOptions = {},
): InboxThread[] {
  const byContactId = new Map(contacts.map((c) => [c.id, c]));
  const commercialMode = INBOX_ENABLED && Boolean(options.commercial);

  if (!commercialMode) {
    // Pre-layer-3 behavior (61b180652): inbound lead replies only, grouped by (day, contact, channel).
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
        const dayDate = new Date(
          occurred.getFullYear(),
          occurred.getMonth(),
          occurred.getDate(),
          12,
        );
        bucket = {
          id,
          accountId: item.accountId || contact?.accountId || "",
          accountName: contact?.accountName ?? null,
          dayKey,
          dayDate,
          contactId: item.contactId ?? null,
          contact,
          channel,
          latestAt: item.occurredAt,
          latestInboundAt: item.occurredAt,
          messages: [],
          dayGroups: [],
          preview: "",
          unread: false,
          needsReply: false,
          assignedUserId: null,
          assignedUserName: null,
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
      thread.latestInboundAt = thread.latestAt;
      thread.preview = (last?.note ?? "").replace(/\s+/g, " ").trim();
      thread.dayGroups = [
        {
          id: thread.id,
          dayKey: thread.dayKey,
          dayDate: thread.dayDate,
          messages: thread.messages,
        },
      ];
      out.push(thread);
    }

    out.sort((a, b) => Date.parse(b.latestAt) - Date.parse(a.latestAt));
    return out;
  }

  const byAccountId = new Map((options.accounts ?? []).map((a) => [a.id, a.name]));
  const stateByKey = new Map<string, InboxThreadState>();
  for (const state of options.threadStates ?? []) {
    const cKey = state.contactId ?? "__none__";
    stateByKey.set(`${state.accountId}:${cKey}:${state.channel}`, state);
  }

  const buckets = new Map<
    string,
    {
      id: string;
      accountId: string;
      accountName: string | null;
      contactId: string | null;
      contactKey: string;
      contact: Contact | undefined;
      channel: InboxChannel;
      messages: Interaction[];
      hasInbound: boolean;
      latestInboundAt: string | null;
    }
  >();

  for (const item of interactions) {
    const inbound = isInbound(item);
    const outbound = isOutboundMessage(item);
    if (!inbound && !outbound) continue;
    const contact = item.contactId ? byContactId.get(item.contactId) : undefined;
    const channel = toInboxChannel(item, contact);
    if (!channel) continue;

    const accountId = item.accountId || contact?.accountId || "";
    const contactKey = item.contactId ?? "__none__";
    const id = `${accountId}:${contactKey}:${channel}`;

    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = {
        id,
        accountId,
        accountName: byAccountId.get(accountId) ?? contact?.accountName ?? null,
        contactId: item.contactId ?? null,
        contactKey,
        contact,
        channel,
        messages: [],
        hasInbound: false,
        latestInboundAt: null,
      };
      buckets.set(id, bucket);
    }
    bucket.messages.push(item);
    if (inbound) {
      bucket.hasInbound = true;
      if (
        !bucket.latestInboundAt ||
        Date.parse(item.occurredAt) > Date.parse(bucket.latestInboundAt)
      ) {
        bucket.latestInboundAt = item.occurredAt;
      }
    }
  }

  const out: InboxThread[] = [];
  for (const bucket of buckets.values()) {
    if (
      !bucket.hasInbound &&
      !options.includeOutboundThreads &&
      !options.activeThreadKeys?.has(bucket.id)
    ) {
      continue;
    }
    bucket.messages.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
    const last = bucket.messages[0];
    const latestAt = last?.occurredAt ?? new Date(0).toISOString();
    const occurred = new Date(latestAt);
    const dayKey = localDayKey(latestAt);
    const dayDate = new Date(occurred.getFullYear(), occurred.getMonth(), occurred.getDate(), 12);

    const byDay = new Map<string, InboxDayGroup>();
    for (const msg of bucket.messages) {
      const mDayKey = localDayKey(msg.occurredAt);
      let group = byDay.get(mDayKey);
      if (!group) {
        const d = new Date(msg.occurredAt);
        group = {
          id: `${bucket.id}:${mDayKey}`,
          dayKey: mDayKey,
          dayDate: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12),
          messages: [],
        };
        byDay.set(mDayKey, group);
      }
      group.messages.push(msg);
    }
    const dayGroups = [...byDay.values()].sort((a, b) => b.dayKey.localeCompare(a.dayKey));

    const state = stateByKey.get(bucket.id);
    const lastReadAt = state?.lastReadAt ?? null;
    const unread =
      bucket.latestInboundAt !== null &&
      (!lastReadAt || Date.parse(bucket.latestInboundAt) > Date.parse(lastReadAt));
    const needsReply = last ? isInbound(last) : false;

    out.push({
      id: bucket.id,
      accountId: bucket.accountId,
      accountName: bucket.accountName,
      dayKey,
      dayDate,
      contactId: bucket.contactId,
      contact: bucket.contact,
      channel: bucket.channel,
      latestAt,
      latestInboundAt: bucket.latestInboundAt,
      messages: bucket.messages,
      dayGroups,
      preview: (last?.note ?? "").replace(/\s+/g, " ").trim(),
      unread,
      needsReply,
      assignedUserId: state?.assignedUserId ?? null,
      assignedUserName: state?.assignedUserName ?? null,
    });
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
 * Commercial inbox across Email, LinkedIn, and WhatsApp: full conversation history,
 * read/unread and owner assignment persistence, pending approval shortcuts, and in-app reply composer.
 */
export function InteractionsInbox({
  interactions,
  contacts,
  archived,
  gmail = false,
  commercial = false,
  sources = [],
  initialContactId = null,
  pickerOpenFor,
  watching,
  onWatch,
  onOpenRecord,
  accounts,
  threadStates,
  senderAccounts,
  members,
  currentUserId,
  pendingSequences,
  pendingApprovals,
  includeOutboundThreads = false,
  onMarkRead,
  onAssignThread,
  onSendReply,
  onApproveSequence,
  onRejectSequence,
  onAnswerApproval,
  onOpenAccount,
  onOpenSequences,
  onOpenApprovals,
  callActions,
}: {
  interactions: readonly Interaction[];
  contacts: readonly Contact[];
  archived: boolean;
  gmail?: boolean;
  /** Enables commercial Hub inbox UI (workflow filters, read/owner state, composer, approvals). Off on AccountPage. */
  commercial?: boolean;
  sources?: readonly { name: string; slug: string }[];
  initialContactId?: string | null;
  pickerOpenFor?: string;
  /** Whether the person hears when each contact replies, and the way to change it. */
  watching?: ReadonlyMap<string, boolean>;
  onWatch?: (contactId: string, watching: boolean) => void;
  onOpenRecord?: (activeContactId: string | null) => void;
  accounts?: readonly Pick<Account, "id" | "name">[];
  threadStates?: readonly InboxThreadState[];
  senderAccounts?: readonly SenderAccount[];
  members?: readonly { userId: string; name: string }[];
  currentUserId?: string | null;
  pendingSequences?: readonly Sequence[];
  pendingApprovals?: readonly PendingApproval[];
  includeOutboundThreads?: boolean;
  onMarkRead?: (input: MarkInboxThreadReadInput) => Promise<unknown> | unknown;
  onAssignThread?: (input: AssignInboxThreadInput) => Promise<unknown> | unknown;
  onSendReply?: (input: SendInboxReplyInput) => Promise<unknown>;
  onApproveSequence?: (sequenceId: string) => Promise<unknown> | unknown;
  onRejectSequence?: (sequenceId: string) => Promise<unknown> | unknown;
  onAnswerApproval?: (approval: PendingApproval, answer: string) => Promise<unknown> | unknown;
  onOpenAccount?: (accountId: string) => void;
  onOpenSequences?: () => void;
  onOpenApprovals?: () => void;
  callActions?: CallIntelligenceActions;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  const formatDay = useDayText();
  const labels = useChannelLabels();
  const commercialMode = INBOX_ENABLED && commercial;

  const [activeThreadKeys, setActiveThreadKeys] = useState<ReadonlySet<string>>(() => new Set());

  const allThreads = useMemo(
    () =>
      buildInboxThreads(interactions, contacts, {
        ...(accounts ? { accounts } : {}),
        ...(threadStates ? { threadStates } : {}),
        includeOutboundThreads,
        activeThreadKeys,
        commercial: commercialMode,
      }),
    [
      interactions,
      contacts,
      accounts,
      threadStates,
      includeOutboundThreads,
      activeThreadKeys,
      commercialMode,
    ],
  );

  const [channelFilter, setChannelFilter] = useState<InboxChannel | "all">("all");
  const [contactFilter, setContactFilter] = useState<string | null>(initialContactId);
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [ownerFilter, setOwnerFilter] = useState<string>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [needsReplyOnly, setNeedsReplyOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(allThreads[0]?.id ?? null);

  // Composer state
  const [replyChannel, setReplyChannel] = useState<InboxChannel>("whatsapp");
  const [replyAddress, setReplyAddress] = useState<string>("");
  const [replySubject, setReplySubject] = useState<string>("");
  const [replyBody, setReplyBody] = useState<string>("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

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

  const accountOptions = useMemo(() => {
    if (!accounts || accounts.length <= 1) return [];
    const seen = new Set(allThreads.map((th) => th.accountId));
    return accounts.filter((a) => seen.has(a.id));
  }, [accounts, allThreads]);

  const visibleThreads = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allThreads.filter((th) => {
      if (channelFilter !== "all" && th.channel !== channelFilter) return false;
      if (accountFilter !== "all" && th.accountId !== accountFilter) return false;
      if (unreadOnly && !th.unread) return false;
      if (needsReplyOnly && !th.needsReply) return false;
      if (ownerFilter === "__mine__") {
        if (!currentUserId || th.assignedUserId !== currentUserId) return false;
      } else if (ownerFilter === "__unassigned__") {
        if (th.assignedUserId !== null) return false;
      } else if (ownerFilter !== "all") {
        if (th.assignedUserId !== ownerFilter) return false;
      }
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
      const accountName = th.accountName?.toLowerCase() ?? "";
      if (name.includes(needle) || role.includes(needle) || accountName.includes(needle)) {
        return true;
      }
      return th.messages.some((m) => (m.note ?? "").toLowerCase().includes(needle));
    });
  }, [
    allThreads,
    channelFilter,
    accountFilter,
    unreadOnly,
    needsReplyOnly,
    ownerFilter,
    currentUserId,
    activeContactFilter,
    search,
  ]);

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

  // In pre-layer-3 mode (commercialMode === false), stack earlier days of the same contact & channel.
  const legacyHistory = useMemo(() => {
    if (commercialMode || !selectedThread) return [];
    return allThreads
      .filter(
        (th) =>
          th.contactId === selectedThread.contactId &&
          th.channel === selectedThread.channel &&
          th.dayKey <= selectedThread.dayKey,
      )
      .sort((a, b) => b.dayKey.localeCompare(a.dayKey));
  }, [allThreads, selectedThread, commercialMode]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedThreadId = selectedThread?.id;
  useLayoutEffect(() => {
    if (selectedThreadId && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [selectedThreadId]);

  useEffect(() => {
    if (!selectedThread) return;
    setReplyChannel(selectedThread.channel);
    setReplyAddress("");
    setReplySubject(selectedThread.accountName ? `Re: ${selectedThread.accountName}` : "");
    setReplyBody("");
    setReplyError(null);
  }, [selectedThread?.id]);

  const hasFilters =
    channelFilter !== "all" ||
    accountFilter !== "all" ||
    ownerFilter !== "all" ||
    unreadOnly ||
    needsReplyOnly ||
    activeContactFilter !== null ||
    search.trim().length > 0;

  const replyTarget = useMemo(() => {
    if (!selectedThread?.contact) return null;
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

  // Channels on which the selected contact has an address (for channel switching in the composer).
  const reachableChannels = useMemo(() => {
    if (!selectedThread) return [] as InboxChannel[];
    if (!selectedThread.contact) return [selectedThread.channel];
    const available = CHANNELS.filter(
      (ch) => ch === selectedThread.channel || addressesOn(selectedThread.contact!, ch).length > 0,
    );
    return available.length > 0 ? available : [selectedThread.channel];
  }, [selectedThread]);

  const activeReplyAddresses = useMemo(() => {
    if (!selectedThread?.contact) return [];
    const options = addressesOn(selectedThread.contact, replyChannel);
    const latestAddr = selectedThread.messages[0]?.address;
    if (replyChannel === selectedThread.channel && latestAddr) {
      const used = options.find((o) => sameAddress(replyChannel, o.value, latestAddr));
      if (used) return [used, ...options.filter((o) => o !== used)];
    }
    return options;
  }, [selectedThread, replyChannel]);

  const composerTarget = useMemo(() => {
    if (!selectedThread?.contact) return null;
    const latest = selectedThread.messages[0];
    return replyTargets(
      latest?.kind ?? "message_received",
      replyChannel,
      selectedThread.contact,
      replyChannel === selectedThread.channel ? latest?.address : null,
    );
  }, [selectedThread, replyChannel]);

  const connectedSenderChannels = useMemo(() => {
    const set = new Set<InboxChannel>();
    for (const acc of senderAccounts ?? []) {
      if (acc.status === "connected") set.add(acc.channel);
    }
    return set;
  }, [senderAccounts]);

  const canSendInApp =
    Boolean(onSendReply) &&
    connectedSenderChannels.has(replyChannel) &&
    activeReplyAddresses.length > 0;

  // Pending approvals for the selected thread's account
  const threadPendingSequences = useMemo(() => {
    if (!selectedThread || !pendingSequences) return [];
    return pendingSequences.filter(
      (seq) => seq.status === "proposed" && seq.accountId === selectedThread.accountId,
    );
  }, [selectedThread, pendingSequences]);

  const threadPendingApprovals = useMemo(() => {
    if (!selectedThread || !pendingApprovals) return [];
    return pendingApprovals.filter((app) => {
      if (app.accountId && app.accountId === selectedThread.accountId) return true;
      const text =
        app.block.kind === "ask"
          ? `${app.block.text ?? ""} ${app.block.detail ?? ""}`.toLowerCase()
          : "";
      const accName = selectedThread.accountName?.toLowerCase();
      const contactName = selectedThread.contact?.name.toLowerCase();
      return Boolean(
        (accName && accName.length >= 3 && text.includes(accName)) ||
          (contactName && contactName.length >= 3 && text.includes(contactName)),
      );
    });
  }, [selectedThread, pendingApprovals]);

  const showCommercialFilters =
    commercialMode &&
    (Boolean(threadStates) ||
      Boolean(onMarkRead) ||
      Boolean(onAssignThread) ||
      Boolean(members && members.length > 0) ||
      accountOptions.length > 1);

  const showComposerSection =
    commercialMode && !archived && (Boolean(onSendReply) || senderAccounts !== undefined);

  const showContactBar = contactOptions.list.length + (contactOptions.unnamed > 0 ? 1 : 0) > 1;

  async function handleSendReply(event: FormEvent) {
    event.preventDefault();
    if (!selectedThread || !onSendReply || sendingReply || !replyBody.trim()) return;
    const chosenAddr = replyAddress || activeReplyAddresses[0]?.value;
    setSendingReply(true);
    setReplyError(null);
    try {
      await onSendReply({
        accountId: selectedThread.accountId,
        contactId: selectedThread.contactId,
        channel: replyChannel,
        ...(chosenAddr ? { address: chosenAddr } : {}),
        ...(replyChannel === "email" && replySubject.trim()
          ? { subject: replySubject.trim() }
          : {}),
        body: replyBody.trim(),
      });
      const targetKey = `${selectedThread.accountId}:${selectedThread.contactId ?? "__none__"}:${replyChannel}`;
      setActiveThreadKeys((prev) => {
        const next = new Set(prev);
        next.add(targetKey);
        return next;
      });
      setReplyBody("");
      if (replyChannel !== selectedThread.channel) {
        setSelectedId(targetKey);
      }
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : t`Could not send reply. Try again.`);
    } finally {
      setSendingReply(false);
    }
  }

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

      {/* Commercial workflow filters: Unread, Needs reply, Mine, Owner, Account */}
      {showCommercialFilters ? (
        <div
          data-testid="inbox-workflow-filters"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/15 px-4 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="inbox-filter-unread"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((v) => !v)}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
                unreadOnly
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <CircleDot className="size-3" aria-hidden="true" />
              <Trans>Unread</Trans>
              <span className="tabular-nums opacity-70">
                {allThreads.filter((th) => th.unread).length}
              </span>
            </button>

            <button
              type="button"
              data-testid="inbox-filter-needs-reply"
              aria-pressed={needsReplyOnly}
              onClick={() => setNeedsReplyOnly((v) => !v)}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
                needsReplyOnly
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <Trans>Needs reply</Trans>
              <span className="tabular-nums opacity-70">
                {allThreads.filter((th) => th.needsReply).length}
              </span>
            </button>

            {currentUserId ? (
              <button
                type="button"
                data-testid="inbox-filter-mine"
                aria-pressed={ownerFilter === "__mine__"}
                onClick={() => setOwnerFilter((curr) => (curr === "__mine__" ? "all" : "__mine__"))}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
                  ownerFilter === "__mine__"
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <UserCheck className="size-3" aria-hidden="true" />
                <Trans>Mine</Trans>
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {accountOptions.length > 1 ? (
              <NativeSelect
                aria-label={t`Filter by account`}
                data-testid="inbox-filter-account"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="h-7 text-xs"
              >
                <NativeSelectOption value="all">{t`All accounts`}</NativeSelectOption>
                {accountOptions.map((acc) => (
                  <NativeSelectOption key={acc.id} value={acc.id}>
                    {acc.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}

            {members && members.length > 0 ? (
              <NativeSelect
                aria-label={t`Filter by owner`}
                data-testid="inbox-filter-owner"
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                className="h-7 text-xs"
              >
                <NativeSelectOption value="all">{t`All owners`}</NativeSelectOption>
                {currentUserId ? (
                  <NativeSelectOption value="__mine__">{t`Mine`}</NativeSelectOption>
                ) : null}
                <NativeSelectOption value="__unassigned__">{t`Unassigned`}</NativeSelectOption>
                {members.map((m) => (
                  <NativeSelectOption key={m.userId} value={m.userId}>
                    {m.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
          </div>
        </div>
      ) : null}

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
                setAccountFilter("all");
                setOwnerFilter("all");
                setUnreadOnly(false);
                setNeedsReplyOnly(false);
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
          {/* Left thread list */}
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
              className={cn(
                commercialMode ? "max-h-[540px]" : "max-h-[480px]",
                "divide-y divide-border overflow-y-auto",
              )}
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
                    {...(commercialMode
                      ? {
                          "data-unread": thread.unread ? "true" : "false",
                          "data-needs-reply": thread.needsReply ? "true" : "false",
                        }
                      : {})}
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
                          {thread.unread && showCommercialFilters ? (
                            <span
                              data-testid="inbox-thread-unread"
                              title={t`Unread`}
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-foreground"
                            />
                          ) : null}
                          <span
                            className={cn(
                              "truncate text-xs text-foreground",
                              thread.unread && showCommercialFilters
                                ? "font-semibold"
                                : "font-medium",
                            )}
                          >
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

                      {commercialMode && thread.accountName && accountOptions.length > 1 ? (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {thread.accountName}
                        </div>
                      ) : null}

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

                      {showCommercialFilters && (thread.needsReply || thread.assignedUserName) ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {thread.needsReply ? (
                            <span
                              data-testid="inbox-thread-needs-reply"
                              className="inline-flex items-center rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                            >
                              <Trans>Needs reply</Trans>
                            </span>
                          ) : null}
                          {thread.assignedUserName ? (
                            <span
                              data-testid="inbox-thread-assignee"
                              className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground"
                            >
                              {thread.assignedUserName}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right detail pane */}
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
                        {commercialMode && selectedThread.accountName && onOpenAccount ? (
                          <button
                            type="button"
                            data-testid="inbox-account-link"
                            onClick={() => onOpenAccount(selectedThread.accountId)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                          >
                            <Building2
                              className="size-3 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>{selectedThread.accountName}</span>
                            <ArrowUpRight
                              className="size-3 text-muted-foreground"
                              aria-hidden="true"
                            />
                          </button>
                        ) : null}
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

                  <div className="flex flex-wrap items-center gap-2">
                    {commercialMode && onMarkRead ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid="inbox-mark-read"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() =>
                          void onMarkRead({
                            accountId: selectedThread.accountId,
                            contactId: selectedThread.contactId,
                            channel: selectedThread.channel,
                            read: selectedThread.unread,
                          })
                        }
                      >
                        {selectedThread.unread ? (
                          <>
                            <CheckCheck className="size-3.5" aria-hidden="true" />
                            <Trans>Mark as read</Trans>
                          </>
                        ) : (
                          <>
                            <MailOpen className="size-3.5" aria-hidden="true" />
                            <Trans>Mark as unread</Trans>
                          </>
                        )}
                      </Button>
                    ) : null}

                    {commercialMode && onAssignThread && members && members.length > 0 ? (
                      <NativeSelect
                        aria-label={t`Assign conversation owner`}
                        data-testid="inbox-assign-member"
                        value={selectedThread.assignedUserId ?? ""}
                        onChange={(e) =>
                          void onAssignThread({
                            accountId: selectedThread.accountId,
                            contactId: selectedThread.contactId,
                            channel: selectedThread.channel,
                            assignedUserId: e.target.value || null,
                          })
                        }
                        className="h-8 text-xs"
                      >
                        <NativeSelectOption value="">{t`Unassigned`}</NativeSelectOption>
                        {members.map((m) => (
                          <NativeSelectOption key={m.userId} value={m.userId}>
                            {m.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : null}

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

                {/* Pending approvals banner in the thread (Layer 4 & Sequences integration) */}
                {commercialMode &&
                (threadPendingSequences.length > 0 || threadPendingApprovals.length > 0) ? (
                  <div
                    data-testid="inbox-pending-approval"
                    className="space-y-2 border-b border-border bg-muted/30 px-4 py-2.5"
                  >
                    {threadPendingSequences.map((seq) => {
                      const firstStep = [...seq.steps].sort((a, b) => a.order - b.order)[0];
                      return (
                        <div
                          key={seq.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 font-medium text-foreground">
                              <Zap className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              <span>
                                <Trans>Draft awaiting approval</Trans>
                              </span>
                              <span className="text-muted-foreground">· {seq.name}</span>
                            </div>
                            {firstStep ? (
                              <div className="truncate text-muted-foreground">
                                {firstStep.subject ?? firstStep.body ?? firstStep.title}
                              </div>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {onApproveSequence ? (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs"
                                data-testid={`inbox-approve-sequence-${seq.id}`}
                                onClick={() => void onApproveSequence(seq.id)}
                              >
                                <Check className="size-3" aria-hidden="true" />
                                <Trans>Approve</Trans>
                              </Button>
                            ) : null}
                            {onRejectSequence ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                data-testid={`inbox-reject-sequence-${seq.id}`}
                                onClick={() => void onRejectSequence(seq.id)}
                              >
                                <Trans>Reject</Trans>
                              </Button>
                            ) : null}
                            {onOpenApprovals ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs"
                                onClick={onOpenApprovals}
                              >
                                <Trans>Approvals</Trans>
                                <ArrowUpRight className="size-3" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}

                    {threadPendingApprovals.map((app) => (
                      <div
                        key={app.messageId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <Zap className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            <span>
                              <Trans>Draft awaiting approval</Trans>
                            </span>
                            <span className="text-muted-foreground">· {app.botName}</span>
                          </div>
                          {app.block.kind === "ask" ? (
                            <div className="truncate text-muted-foreground">
                              {app.block.text || app.block.detail}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {onAnswerApproval ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs"
                                data-testid={`inbox-approve-chat-${app.messageId}`}
                                onClick={() => void onAnswerApproval(app, "allow")}
                              >
                                <Check className="size-3" aria-hidden="true" />
                                <Trans>Approve</Trans>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                data-testid={`inbox-reject-chat-${app.messageId}`}
                                onClick={() => void onAnswerApproval(app, "deny")}
                              >
                                <Trans>Reject</Trans>
                              </Button>
                            </>
                          ) : null}
                          {onOpenApprovals ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              onClick={onOpenApprovals}
                            >
                              <Trans>Approvals</Trans>
                              <ArrowUpRight className="size-3" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div
                  ref={scrollRef}
                  data-testid="inbox-conversation"
                  className="max-h-[420px] flex-1 space-y-3 overflow-y-auto p-4"
                >
                  {(commercialMode ? selectedThread.dayGroups : legacyHistory).map(
                    (day, dayIndex) => (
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
                            commercialMode
                              ? dayIndex === 0
                                ? "inbox-messages"
                                : "inbox-messages-older"
                              : day.id === selectedThread.id
                                ? "inbox-messages"
                                : "inbox-messages-older"
                          }
                        >
                          {day.messages.map((msg) => {
                            const inbound = isInbound(msg);
                            const sender =
                              !commercialMode || inbound
                                ? (selectedThread.contact?.name ?? t`Lead`)
                                : (msg.author?.name ?? t`You`);
                            const addr = msg.address
                              ? addressText(selectedThread.channel, msg.address)
                              : null;
                            return (
                              <li
                                key={msg.id}
                                data-testid="inbox-message"
                                {...(commercialMode
                                  ? { "data-direction": inbound ? "inbound" : "outbound" }
                                  : {})}
                                className={cn(
                                  "rounded-lg border px-3.5 py-2.5",
                                  !commercialMode || inbound
                                    ? "border-border bg-card"
                                    : "border-border/80 bg-muted/35",
                                )}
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
                                    ) : commercialMode && msg.origin === "sequence" ? (
                                      <span className="text-[11px] text-muted-foreground">
                                        · <Trans>Sequence</Trans>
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
                                  <>
                                    <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-foreground/95">
                                      <PhoneIncoming
                                        size={14}
                                        strokeWidth={1.8}
                                        aria-hidden="true"
                                      />
                                      <Trans>Incoming call</Trans>
                                    </p>
                                    {msg.audio ||
                                    (msg.callAnalysis &&
                                      msg.callAnalysis.transcriptStatus !== "no_audio") ? (
                                      <CallIntelligenceCard
                                        interactionId={msg.id}
                                        kind={msg.kind}
                                        audio={msg.audio}
                                        analysis={msg.callAnalysis}
                                        archived={archived}
                                        compact
                                        {...(callActions ? { actions: callActions } : {})}
                                      />
                                    ) : commercialMode ? (
                                      <div
                                        data-testid="inbox-call-summary-slot"
                                        className="mt-1.5 rounded-md border border-dashed border-border/70 bg-muted/20 px-2.5 py-1.5 text-xs text-muted-foreground"
                                      >
                                        <span>
                                          {msg.note || t`Call summary and notes will appear here`}
                                        </span>
                                      </div>
                                    ) : null}
                                  </>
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
                                    {msg.callAnalysis &&
                                    msg.callAnalysis.transcriptStatus !== "no_audio" ? (
                                      <CallIntelligenceCard
                                        interactionId={msg.id}
                                        kind={msg.kind}
                                        audio={msg.audio}
                                        analysis={msg.callAnalysis}
                                        archived={archived}
                                        showPlayer={false}
                                        compact
                                        {...(callActions ? { actions: callActions } : {})}
                                      />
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
                    ),
                  )}
                </div>

                {/* In-app Reply Composer or No-Sender Fallback */}
                {showComposerSection ? (
                  <div className="border-t border-border bg-card px-4 py-3">
                    {reachableChannels.length > 1 ? (
                      <div
                        data-testid="inbox-composer-channels"
                        className="mb-2.5 flex flex-wrap items-center gap-1.5 text-xs"
                      >
                        <span className="text-muted-foreground">
                          <Trans>Reply channel:</Trans>
                        </span>
                        {reachableChannels.map((ch) => {
                          const active = replyChannel === ch;
                          return (
                            <button
                              key={ch}
                              type="button"
                              data-testid={`inbox-composer-channel-${ch}`}
                              aria-pressed={active}
                              onClick={() => {
                                setReplyChannel(ch);
                                setReplyAddress("");
                                setReplyError(null);
                              }}
                              className={cn(
                                "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs transition-colors",
                                active
                                  ? "border-foreground bg-foreground text-background"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              <ChannelMark channel={ch} size={12} />
                              <span>{labels.channel(ch)}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {canSendInApp ? (
                      <form
                        data-testid="inbox-reply-composer"
                        onSubmit={handleSendReply}
                        className="space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                            <ChannelMark channel={replyChannel} size={13} />
                            <span>
                              {replyChannel === "email" ? (
                                <Trans>Sending by email</Trans>
                              ) : replyChannel === "whatsapp" ? (
                                <Trans>Sending on WhatsApp</Trans>
                              ) : (
                                <Trans>Sending on LinkedIn</Trans>
                              )}
                            </span>
                          </span>

                          {activeReplyAddresses.length > 1 ? (
                            <NativeSelect
                              aria-label={t`Recipient address`}
                              data-testid="inbox-reply-address"
                              value={replyAddress || activeReplyAddresses[0]?.value || ""}
                              onChange={(e) => setReplyAddress(e.target.value)}
                              className="h-7 text-xs"
                            >
                              {activeReplyAddresses.map((opt) => (
                                <NativeSelectOption key={opt.value} value={opt.value}>
                                  {addressText(replyChannel, opt.value)}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          ) : activeReplyAddresses[0] ? (
                            <span className="tabular-nums">
                              {addressText(replyChannel, activeReplyAddresses[0].value)}
                            </span>
                          ) : null}
                        </div>

                        {replyChannel === "linkedin" ? (
                          <div className="text-[11px] text-muted-foreground">
                            <Trans>
                              Direct message via LinkedIn bridge (for existing connections).
                              Connection requests must be sent on LinkedIn.
                            </Trans>
                          </div>
                        ) : null}

                        {replyChannel === "email" ? (
                          <Input
                            type="text"
                            data-testid="inbox-reply-subject"
                            aria-label={t`Email subject`}
                            placeholder={t`Subject`}
                            value={replySubject}
                            onChange={(e) => setReplySubject(e.target.value)}
                            className="h-8 text-xs"
                          />
                        ) : null}

                        <Textarea
                          data-testid="inbox-reply-body"
                          aria-label={t`Write your reply`}
                          placeholder={t`Write your reply...`}
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          rows={2}
                          className="text-xs"
                        />

                        {replyError ? (
                          <div role="alert" className="text-xs text-destructive">
                            {replyError}
                          </div>
                        ) : null}

                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            data-testid="inbox-reply-send"
                            disabled={sendingReply || !replyBody.trim()}
                            className="h-8 gap-1.5 text-xs"
                          >
                            <Send className="size-3.5" aria-hidden="true" />
                            {sendingReply ? <Trans>Sending...</Trans> : <Trans>Send reply</Trans>}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div
                        data-testid="inbox-no-sender-fallback"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
                      >
                        <span>
                          <Trans>Connect the sender in Sequences to reply from here.</Trans>
                        </span>
                        <div className="flex items-center gap-2">
                          {onOpenSequences ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={onOpenSequences}
                            >
                              <Trans>Open Sequences</Trans>
                              <ArrowUpRight className="size-3" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {composerTarget && replyChannel !== selectedThread.channel ? (
                            <ReplyAction
                              channel={composerTarget.channel}
                              options={composerTarget.options}
                              used={composerTarget.used}
                              label={labels.reply(replyChannel)}
                              variant="outline"
                              gmail={gmail}
                            />
                          ) : null}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Workspace-wide commercial inbox tab in `/app/hub?tab=inbox`:
 * brings together all leads' conversations across Email, LinkedIn, and WhatsApp.
 */
export function WorkspaceInteractionsInbox() {
  if (!INBOX_ENABLED) return null;
  return <WorkspaceInteractionsInboxContent />;
}

function WorkspaceInteractionsInboxContent() {
  const navigate = useNavigate();
  const data = useAccounts();
  const { me, members } = useWorkspaceOwnership();
  const inbox = useAccountInteractions(undefined, { includeThreadStates: true });
  const sender = useSenderAccounts();
  const { sequences, act: actOnSequence } = useSequences({ status: "proposed" });
  const pending = usePendingApprovals();
  const gmail = sender.accounts.some(
    (acc) => acc.channel === "email" && acc.status === "connected",
  );

  return (
    <InteractionsInbox
      commercial
      interactions={inbox.interactions}
      contacts={data.contacts}
      accounts={data.accounts}
      threadStates={inbox.threadStates}
      senderAccounts={sender.accounts}
      members={members}
      currentUserId={me?.userId ?? null}
      pendingSequences={sequences}
      pendingApprovals={pending.approvals}
      archived={false}
      gmail={gmail}
      includeOutboundThreads={false}
      onMarkRead={(input) => inbox.markThreadRead(input)}
      onAssignThread={(input) => inbox.assignThread(input)}
      onSendReply={(input) => inbox.sendReply(input)}
      onApproveSequence={(id) => actOnSequence("approve", id)}
      onRejectSequence={(id) => actOnSequence("reject", id)}
      onAnswerApproval={(app, answer) => pending.answer(app, answer)}
      onOpenAccount={(accountId) => navigate(`/app/contas/${encodeURIComponent(accountId)}`)}
      onOpenSequences={() => navigate("/app/sequencias")}
      onOpenApprovals={() => navigate("/app/aprovacoes")}
      callActions={{
        onAcceptNote: (input) => inbox.acceptCallNote(input),
        onDiscardNote: (interactionId) => inbox.discardCallNote(interactionId),
        onReprocess: (interactionId) => inbox.reprocessCallAnalysis(interactionId),
        onQueueFollowUp: (input) => inbox.queueCallFollowUp(input),
        onUploadAudio: (interactionId, file) => inbox.uploadInteractionAudio(interactionId, file),
      }}
    />
  );
}
