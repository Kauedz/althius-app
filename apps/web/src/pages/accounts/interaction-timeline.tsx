import type { Contact, Interaction, InteractionChannel, InteractionKind } from "@althius/contracts";
import { isValidMeetingUrl } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeftRight, ChevronDown, ExternalLink } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useId, useMemo, useRef, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { addressText, replyTargets } from "../../lib/accounts/contact-links";
import type {
  TimelineDay,
  TimelineEntry,
  TimelineNote,
} from "../../lib/accounts/interaction-timeline";
import { buildTimeline } from "../../lib/accounts/interaction-timeline";
import { AGENDA_ENABLED } from "../../lib/features";
import { ChannelMark } from "../sequences/channel-mark";
import { type CallIntelligenceActions, CallIntelligenceCard } from "./call-intelligence";
import { ReplyAction } from "./reply-action";
import { MeetingScribble, NoteScribble, PhoneScribble } from "./timeline-marks";

/** What each kind of touch is called. */
export function useKindLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionKind, string> = {
    email_sent: t`Email sent`,
    email_received: t`Email received`,
    message_received: t`Message received`,
    message_sent: t`Message sent`,
    call: t({ message: "Call", context: "interaction kind" }),
    meeting: t`Meeting`,
    note: t({ message: "Note", context: "interaction kind" }),
  };
  return (kind: InteractionKind) => labels[kind];
}

export function useChannelLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionChannel, string> = {
    email: t`Email`,
    whatsapp: t`WhatsApp`,
    linkedin: t`LinkedIn`,
    phone: t`Phone`,
  };
  return (channel: InteractionChannel) => labels[channel];
}

/** The button that opens the conversation where it happened, so the person can answer at once. */
function useReplyLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionChannel, string> = {
    email: t`Reply by email`,
    whatsapp: t`Reply on WhatsApp`,
    linkedin: t`Reply on LinkedIn`,
    phone: t`Call back`,
  };
  return (channel: InteractionChannel) => labels[channel];
}

/** Opens the conversation with the person, when there is nothing of theirs to answer. */
function useOpenLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionChannel, string> = {
    email: t`Write an e-mail`,
    whatsapp: t`Open on WhatsApp`,
    linkedin: t`Open on LinkedIn`,
    phone: t`Call`,
  };
  return (channel: InteractionChannel) => labels[channel];
}

const HOUR_MS = 3_600_000;

function extractMeetingUrl(notes: readonly TimelineNote[]): string | null {
  for (const item of notes) {
    const match = item.note.match(/https?:\/\/[^\s)>"']+/i);
    if (match?.[0] && isValidMeetingUrl(match[0])) {
      return match[0];
    }
  }
  return null;
}

const clock = (iso: string, locale?: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

function formatEntryTime(
  iso: string,
  nowMs: number,
  isToday: boolean,
  locale?: string,
): { short: string; full: string } {
  const date = new Date(iso);
  const full = date.toLocaleString(locale);
  const ageMs = nowMs - date.getTime();
  if (isToday && ageMs >= 0 && ageMs < 12 * HOUR_MS) {
    const minutes = Math.floor(ageMs / 60_000);
    if (minutes < 1) return { short: "Now", full };
    if (minutes < 60) return { short: `${minutes}m`, full };
    return { short: `${Math.floor(minutes / 60)}h`, full };
  }
  return { short: clock(iso, locale), full };
}

function useDayLabel() {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  return (day: TimelineDay) => {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
    const same = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (same(day.date, today)) return { label: t`Today`, isToday: true };
    if (same(day.date, yesterday)) return { label: t`Yesterday`, isToday: false };
    return {
      label: day.date.toLocaleDateString(locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
        ...(day.date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
      }),
      isToday: false,
    };
  };
}

/** Circular timeline node marker, showing the contact photo on replies when present or the channel/event mark. */
function TimelineMarker({
  channel,
  kind,
  label,
  tone,
  avatar,
}: {
  channel: InteractionChannel | null;
  kind: InteractionKind;
  label: string;
  tone: "neutral" | "success";
  avatar?: string | null | undefined;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const sequence =
    channel === "email" || channel === "whatsapp" || channel === "linkedin" ? channel : null;
  const call = channel === "phone" || kind === "call";
  const note = kind === "note";

  return (
    <span
      role="img"
      aria-label={label}
      data-tone={tone}
      className={cn(
        "relative z-1 flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full border ring-4 ring-background transition-transform duration-200 motion-reduce:transition-none",
        tone === "success" ? "border-success/50 bg-success/10" : "border-border bg-card",
      )}
    >
      {avatar && !photoFailed ? (
        <img
          src={avatar}
          alt=""
          width={28}
          height={28}
          decoding="async"
          onError={() => setPhotoFailed(true)}
          className="size-full object-cover"
        />
      ) : sequence ? (
        <ChannelMark channel={sequence} size={16} />
      ) : note ? (
        <NoteScribble />
      ) : call ? (
        <PhoneScribble />
      ) : (
        <MeetingScribble />
      )}
    </span>
  );
}

/** Moves a message that came in through a bridge to the other side when it was misattributed. */
function FlipButton({
  note,
  onFlip,
}: {
  note: TimelineNote;
  onFlip: ((id: string) => Promise<void>) | undefined;
}) {
  const { t } = useLingui();
  if (!onFlip || note.origin !== "bridge") return null;
  const label = note.voice === "workspace" ? t`Written by them` : t`Written by me`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => void onFlip(note.id).catch(() => undefined)}
      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ArrowLeftRight size={11} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** Actor-first activity title matching the reference timeline grammar. */
function EntryTitle({
  entry,
  person,
  kind,
}: {
  entry: TimelineEntry;
  person: string;
  kind: string;
}) {
  if (entry.voice === "workspace") {
    const actor = entry.author?.kind === "bot" ? entry.author.name : <Trans>You</Trans>;
    return (
      <>
        <span className="font-medium text-foreground">{actor}</span>{" "}
        <span className="text-muted-foreground">
          {person ? <Trans>sent to {person}</Trans> : <Trans>sent</Trans>}
        </span>
      </>
    );
  }
  if (entry.voice === "person") {
    return (
      <>
        <span className="font-medium text-foreground">{person || kind}</span>{" "}
        {person ? (
          <span className="text-muted-foreground">
            {entry.kind === "email_received" ? (
              <Trans>sent an email</Trans>
            ) : (
              <Trans>replied</Trans>
            )}
          </span>
        ) : null}
      </>
    );
  }
  if (!person) return <span className="font-medium text-foreground">{kind}</span>;
  return entry.kind === "note" ? (
    <>
      <span className="font-medium text-foreground">{kind}</span>{" "}
      <span className="text-muted-foreground">
        <Trans>about {person}</Trans>
      </span>
    </>
  ) : (
    <>
      <span className="font-medium text-foreground">{kind}</span>{" "}
      <span className="text-muted-foreground">
        <Trans>with {person}</Trans>
      </span>
    </>
  );
}

function TimelineMessageRow({
  note,
  text,
  speaker,
  locale,
  onFlip,
}: {
  note: TimelineNote;
  /** What to read instead of the stored text, when the sequence wrote it. */
  text?: string;
  speaker: string;
  locale?: string;
  onFlip?: (id: string) => Promise<void>;
}) {
  const mine = note.voice === "workspace";
  return (
    <li
      data-speaker={mine ? "workspace" : "person"}
      className={cn(
        "flex flex-col gap-1 border-l-2 py-1 pl-3",
        mine ? "border-border" : "border-success/60",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{speaker}</span>
        <span className="flex items-center gap-2">
          <FlipButton note={note} onFlip={onFlip} />
          <time dateTime={note.at} className="text-muted-foreground tabular-nums">
            {clock(note.at, locale)}
          </time>
        </span>
      </div>
      <p className="text-[13px] leading-relaxed whitespace-pre-line text-foreground/90">
        {text ?? note.note}
      </p>
    </li>
  );
}

function Entry({
  entry,
  contact,
  last,
  isToday,
  nowMs,
  gmail,
  archived,
  pickerOpen,
  expanded,
  onToggle,
  onFlip,
  callActions,
}: {
  entry: TimelineEntry;
  contact: Contact | undefined;
  last: boolean;
  isToday: boolean;
  nowMs: number;
  gmail: boolean;
  archived?: boolean;
  pickerOpen?: boolean;
  expanded: boolean;
  onToggle: () => void;
  onFlip?: (id: string) => Promise<void>;
  callActions?: CallIntelligenceActions;
}) {
  const { t, i18n } = useLingui();
  const kindLabel = useKindLabel();
  const channelLabel = useChannelLabel();
  const replyLabel = useReplyLabel();
  const openLabel = useOpenLabel();
  const detailId = useId();
  const reply =
    entry.kind === "note" ? null : replyTargets(entry.kind, entry.channel, contact, entry.address);
  const answer = entry.kind === "message_received" || entry.kind === "email_received";
  const person = contact?.name ?? "";
  const you = t`You`;
  const locale = i18n?.locale;
  const where = entry.channel
    ? entry.address
      ? entry.channel === "email"
        ? entry.address
        : `${channelLabel(entry.channel)} ${addressText(entry.channel, entry.address)}`
      : channelLabel(entry.channel)
    : null;
  const meta = [
    kindLabel(entry.kind),
    entry.kind === "note" ? null : where,
    entry.count > 1 ? t`${entry.count} messages` : null,
    entry.origin === "manual" ? t`Recorded by hand` : null,
    AGENDA_ENABLED && entry.origin === "booking" ? t`Booked via link` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const markerLabel = entry.channel ? channelLabel(entry.channel) : kindLabel(entry.kind);
  const meetingUrl = entry.kind === "meeting" ? extractMeetingUrl(entry.notes) : null;
  // Oldest first inside an expanded group so messages read chronologically top-to-bottom.
  const thread = [...entry.notes].reverse();
  const hasCallCard =
    Boolean(entry.audio) ||
    Boolean(entry.callAnalysis && entry.callAnalysis.transcriptStatus !== "no_audio") ||
    (entry.kind === "call" && !archived && Boolean(callActions?.onUploadAudio));
  const hasDetail = thread.length > 0 || hasCallCard;
  const preview = entry.notes[0];
  // A note a sequence wrote when it paused holds only the sequence's name; the sentence is the screen's.
  const sequencePaused = (note: TimelineNote) =>
    entry.kind === "note" && note.origin === "sequence"
      ? t`The sequence "${note.note}" paused after an interaction. Continue it to follow the Yes path.`
      : undefined;
  const summaryPreview = entry.callAnalysis?.summary ?? null;
  const time = formatEntryTime(entry.at, nowMs, isToday, locale);
  const tone = entry.voice === "person" ? "success" : "neutral";
  const speakerOf = (note: TimelineNote) =>
    note.voice === "workspace"
      ? note.author?.kind === "bot"
        ? note.author.name
        : you
      : person || kindLabel(entry.kind);

  return (
    <li
      className="relative flex items-start gap-3 pb-5 last:pb-1"
      data-testid="interaction-entry"
      data-voice={entry.voice}
      data-contact={entry.contactId ?? ""}
    >
      {last ? null : (
        <span
          aria-hidden="true"
          className="absolute top-7 bottom-0 left-3.5 w-px -translate-x-1/2 bg-border"
        />
      )}
      <TimelineMarker
        channel={entry.channel}
        kind={entry.kind}
        label={markerLabel}
        tone={tone}
        avatar={entry.voice === "person" ? contact?.photo : null}
      />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex items-start justify-between gap-2">
          {hasDetail ? (
            <button
              type="button"
              data-timeline-trigger=""
              aria-expanded={expanded}
              aria-controls={expanded ? detailId : undefined}
              onClick={onToggle}
              className="group flex min-w-0 flex-1 cursor-pointer items-start justify-between gap-3 rounded-md py-0.5 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm leading-snug">
                  <EntryTitle entry={entry} person={person} kind={kindLabel(entry.kind)} />
                </span>
                {meta ? <span className="block text-xs text-muted-foreground">{meta}</span> : null}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
                <time
                  className="text-xs text-muted-foreground tabular-nums"
                  dateTime={entry.at}
                  title={time.full}
                >
                  {time.short}
                </time>
                <ChevronDown
                  size={15}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className={cn(
                    "text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                    expanded && "rotate-180",
                  )}
                />
              </span>
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-start justify-between gap-3 py-0.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug">
                  <EntryTitle entry={entry} person={person} kind={kindLabel(entry.kind)} />
                </p>
                {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
              </div>
              <time
                className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums"
                dateTime={entry.at}
                title={time.full}
              >
                {time.short}
              </time>
            </div>
          )}

          {meetingUrl ? (
            <div className="shrink-0 pt-0.5">
              <a
                href={meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="timeline-meeting-link"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <ExternalLink size={12} aria-hidden="true" />
                <Trans>Join meeting</Trans>
              </a>
            </div>
          ) : null}

          {reply ? (
            <div className="shrink-0 pt-0.5">
              <ReplyAction
                channel={reply.channel}
                options={reply.options}
                used={reply.used}
                label={answer ? replyLabel(reply.channel) : openLabel(reply.channel)}
                variant={answer ? "outline" : "ghost"}
                gmail={gmail}
                {...(pickerOpen ? { defaultOpen: true } : {})}
              />
            </div>
          ) : null}
        </div>

        {!expanded && (summaryPreview || preview) ? (
          <div className="mt-1.5 flex items-center justify-between gap-2 border-l-2 border-border pl-3">
            <p className="line-clamp-2 text-[13px] text-muted-foreground">
              {summaryPreview ?? (preview ? (sequencePaused(preview) ?? preview.note) : undefined)}
            </p>
            {entry.notes.length === 1 && preview ? (
              <FlipButton note={preview} onFlip={onFlip} />
            ) : null}
          </div>
        ) : null}

        {expanded && hasDetail ? (
          <div
            id={detailId}
            className="mt-2 rounded-lg border border-border bg-muted/25 px-3 py-2.5"
          >
            {thread.length > 0 ? (
              <ul data-testid="interaction-messages" className="flex flex-col gap-2">
                {thread.map((note) => (
                  <TimelineMessageRow
                    key={note.id}
                    note={note}
                    {...(sequencePaused(note) ? { text: sequencePaused(note) } : {})}
                    speaker={speakerOf(note)}
                    locale={locale}
                    {...(onFlip ? { onFlip } : {})}
                  />
                ))}
              </ul>
            ) : null}
            {hasCallCard ? (
              <CallIntelligenceCard
                interactionId={entry.id}
                kind={entry.kind}
                audio={entry.audio}
                analysis={entry.callAnalysis}
                archived={archived ?? false}
                {...(callActions ? { actions: callActions } : {})}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Activity timeline grouped by day, with sticky day headers, connecting rails, explicit direction per side
 * (never mixing sent and received messages), keyboard navigation and expandable message details.
 */
export function InteractionTimeline({
  interactions,
  contacts,
  sources = [],
  gmail = false,
  archived = false,
  defaultExpandCalls = false,
  pickerOpenFor,
  onFlip,
  callActions,
}: {
  interactions: Interaction[];
  contacts: Contact[];
  /** Moves a bridged message to the other side. */
  onFlip?: (id: string) => Promise<void>;
  /** The person has Gmail connected, so writing an e-mail opens it. */
  gmail?: boolean;
  /** The account is archived: hides write actions like accepting notes or uploading audio. */
  archived?: boolean;
  /** Expand call/analysis entries by default so summaries and transcripts are visible immediately. */
  defaultExpandCalls?: boolean;
  /** Preview only: the entry whose address picker starts open. */
  pickerOpenFor?: string;
  /** A connector that a record came from. Drawn with ConnectorMark, same size as a channel, no plate. */
  sources?: readonly { name: string; slug: string }[];
  /** Actions for accepting/editing/discarding call notes, retrying, queuing follow-up drafts, and uploading audio. */
  callActions?: CallIntelligenceActions;
}) {
  const { t } = useLingui();
  const dayLabel = useDayLabel();
  const scrollerRef = useRef<HTMLElement>(null);
  const days = useMemo(() => buildTimeline(interactions, contacts), [interactions, contacts]);
  const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts]);
  const [toggled, setToggled] = useState<Map<string, boolean>>(() => new Map());
  const nowMs = Date.now();

  function isExpanded(entry: TimelineEntry): boolean {
    const explicit = toggled.get(entry.id);
    if (explicit !== undefined) return explicit;
    return (
      defaultExpandCalls &&
      (entry.kind === "call" ||
        Boolean(entry.callAnalysis && entry.callAnalysis.transcriptStatus !== "no_audio"))
    );
  }

  function toggle(entry: TimelineEntry) {
    setToggled((current) => {
      const next = new Map(current);
      next.set(entry.id, !isExpanded(entry));
      return next;
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const triggers = [
      ...(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-timeline-trigger]") ?? []),
    ];
    const index = triggers.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? triggers.length - 1
          : Math.min(
              Math.max(index + (event.key === "ArrowDown" ? 1 : -1), 0),
              triggers.length - 1,
            );
    triggers[next]?.focus();
  }

  return (
    <section
      ref={scrollerRef}
      aria-label={t`Interactions`}
      data-testid="interaction-timeline"
      onKeyDown={onKeyDown}
      className="rk-scroll max-h-[28rem] overflow-y-auto rounded-xl border border-border bg-background"
    >
      {sources.length > 0 ? (
        <ol className="px-4 pt-4">
          {sources.map((source) => (
            <li
              key={source.slug}
              data-testid="interaction-source"
              className="flex items-center gap-2 pb-4"
            >
              <span className="flex size-5 shrink-0 items-center bg-background">
                <ConnectorMark name={source.name} slug={source.slug} size={20} />
              </span>
              <p className="text-sm font-medium">{source.name}</p>
            </li>
          ))}
        </ol>
      ) : null}
      {days.map((day) => {
        const { label, isToday } = dayLabel(day);
        return (
          <section key={day.day} aria-label={label}>
            <h3 className="sticky top-0 z-2 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-2 text-xs font-medium text-muted-foreground backdrop-blur-sm">
              <span className="capitalize">{label}</span>
              <span className="font-normal tabular-nums">
                {day.count === 1 ? t`1 interaction` : t`${day.count} interactions`}
              </span>
            </h3>
            <ol className="px-4 pt-4 pb-2">
              {day.entries.map((entry, index) => (
                <Entry
                  key={entry.id}
                  entry={entry}
                  contact={entry.contactId ? byId.get(entry.contactId) : undefined}
                  last={index === day.entries.length - 1}
                  isToday={isToday}
                  nowMs={nowMs}
                  gmail={gmail}
                  archived={archived}
                  expanded={isExpanded(entry)}
                  onToggle={() => toggle(entry)}
                  {...(onFlip ? { onFlip } : {})}
                  {...(callActions ? { callActions } : {})}
                  {...(pickerOpenFor === entry.id ? { pickerOpen: true } : {})}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </section>
  );
}
