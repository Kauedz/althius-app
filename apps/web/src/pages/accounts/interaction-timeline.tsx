import type { Contact, Interaction, InteractionChannel, InteractionKind } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeftRight, ChevronDown } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { addressText, replyTargets } from "../../lib/accounts/contact-links";
import type {
  TimelineDay,
  TimelineEntry,
  TimelineNote,
} from "../../lib/accounts/interaction-timeline";
import { buildTimeline } from "../../lib/accounts/interaction-timeline";
import { ChannelMark } from "../sequences/channel-mark";
import { ReplyAction } from "./reply-action";
import { MeetingScribble, NoteScribble, PhoneScribble } from "./timeline-marks";

/** What each kind of touch is called, and who it was by: the reader sees "Message received" under the person. */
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

const clock = (iso: string, locale?: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

/** Yours is the ink of the theme, so it stays the strong side in light and in dark. Theirs stays a card. */
const MINE = "bg-foreground text-background";
const THEIRS = "border border-border bg-card text-card-foreground";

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
    if (same(day.date, today)) return t`Today`;
    if (same(day.date, yesterday)) return t`Yesterday`;
    return day.date.toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(day.date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    });
  };
}

/**
 * The same call Contas remetentes makes: `<ChannelMark channel={channel} />` at its default 20px,
 * sitting in an items-center row with gap-2. The page-colored backing lets the rail run behind it.
 */
function ChannelMarker({
  channel,
  kind,
  label,
}: {
  channel: InteractionChannel | null;
  kind: InteractionKind;
  label: string;
}) {
  const sequence =
    channel === "email" || channel === "whatsapp" || channel === "linkedin" ? channel : null;
  const call = channel === "phone" || kind === "call";
  const note = kind === "note";
  return (
    <span
      role="img"
      aria-label={label}
      className="relative z-1 flex size-5 shrink-0 items-center bg-background"
    >
      {sequence ? (
        <ChannelMark channel={sequence} />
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

/**
 * Moves a message that came in through a bridge to the other side. The bridge could not always tell whose it was, and
 * only the person who was there can: nothing else about a message is ever changed by hand.
 */
function FlipButton({
  note,
  onFlip,
  className,
}: {
  note: TimelineNote;
  onFlip: ((id: string) => Promise<void>) | undefined;
  className?: string;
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
      className={cn(
        "rounded-full p-1 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-hover/message:opacity-100",
        className,
      )}
    >
      <ArrowLeftRight size={12} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

function NoteBubble({
  note,
  speaker,
  mine,
  locale,
  quiet = false,
  onFlip,
}: {
  note: TimelineNote;
  speaker: string;
  mine: boolean;
  locale?: string;
  /** The entry already names both sides; the speaker stays for screen readers only. */
  quiet?: boolean;
  onFlip?: (id: string) => Promise<void>;
}) {
  return (
    <li
      data-speaker={mine ? "workspace" : "person"}
      className={cn(
        "group/message relative flex w-fit max-w-[85%] flex-col gap-0.5 rounded-2xl px-3 py-1.5",
        mine ? cn("self-end", MINE) : cn("self-start", THEIRS),
      )}
    >
      <FlipButton
        note={note}
        onFlip={onFlip}
        className={cn("absolute top-1/2 -translate-y-1/2", mine ? "-left-7" : "-right-7")}
      />
      {speaker ? (
        <span className={cn("text-xs font-medium", mine && "opacity-80", quiet && "sr-only")}>
          {speaker}
        </span>
      ) : null}
      <span className="text-[13px] whitespace-pre-line">{note.note}</span>
      <time
        dateTime={note.at}
        className={cn("text-[11px] tabular-nums", mine ? "opacity-70" : "text-muted-foreground")}
      >
        {clock(note.at, locale)}
      </time>
    </li>
  );
}

const NAME = "font-medium";
const QUIET = "text-muted-foreground";

/**
 * Who an entry is between, as one sentence a translator can reorder: "You to Ana", "You and Ana", "Ana",
 * "Call with Ana", "Note about Ana".
 */
function EntryTitle({
  entry,
  person,
  kind,
}: {
  entry: TimelineEntry;
  person: string;
  kind: string;
}) {
  if (entry.voice === "both") {
    return person ? (
      <span className={NAME}>
        <Trans>You and {person}</Trans>
      </span>
    ) : (
      <span className={NAME}>
        <Trans>You</Trans>
      </span>
    );
  }
  if (entry.voice === "workspace" && entry.author?.kind === "bot") {
    const bot = entry.author.name;
    return person ? (
      <Trans>
        <span className={NAME}>{bot}</span>
        <span className={QUIET}> to </span>
        <span className={NAME}>{person}</span>
      </Trans>
    ) : (
      <span className={NAME}>{bot}</span>
    );
  }
  if (entry.voice === "workspace") {
    return person ? (
      <Trans>
        <span className={NAME}>You</span>
        <span className={QUIET}> to </span>
        <span className={NAME}>{person}</span>
      </Trans>
    ) : (
      <span className={NAME}>
        <Trans>You</Trans>
      </span>
    );
  }
  if (entry.voice === "person") return <span className={NAME}>{person || kind}</span>;
  if (!person) return <span className={NAME}>{kind}</span>;
  return entry.kind === "note" ? (
    <Trans>
      <span className={NAME}>{kind}</span>
      <span className={QUIET}> about </span>
      <span className={NAME}>{person}</span>
    </Trans>
  ) : (
    <Trans>
      <span className={NAME}>{kind}</span>
      <span className={QUIET}> with </span>
      <span className={NAME}>{person}</span>
    </Trans>
  );
}

/** How many of a conversation's latest messages show before it is opened. */
const PREVIEW_MESSAGES = 3;

function Entry({
  entry,
  contact,
  last,
  gmail,
  pickerOpen,
  onFlip,
}: {
  entry: TimelineEntry;
  contact: Contact | undefined;
  last: boolean;
  gmail: boolean;
  /** Preview only: the address picker of this entry starts open. */
  pickerOpen?: boolean;
  onFlip?: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const kindLabel = useKindLabel();
  const channelLabel = useChannelLabel();
  const replyLabel = useReplyLabel();
  const openLabel = useOpenLabel();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const reply =
    entry.kind === "note" ? null : replyTargets(entry.kind, entry.channel, contact, entry.address);
  // The person spoke last (the newest touch is theirs): answering is the next step. Otherwise it only opens the chat.
  const answer = entry.kind === "message_received" || entry.kind === "email_received";
  const first = entry.notes.length === 1 ? entry.notes[0] : undefined;
  const conversation = entry.notes.length > 1;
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
    entry.voice === "event" || entry.voice === "both" ? null : kindLabel(entry.kind),
    entry.kind === "note" ? null : where,
    entry.count > 1 ? t`${entry.count} messages` : null,
    entry.origin === "manual" ? t`Recorded by hand` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const markerLabel = entry.channel ? channelLabel(entry.channel) : kindLabel(entry.kind);
  // Oldest first, so a conversation reads downward to the latest line.
  const thread = [...entry.notes].reverse();
  const shown = open ? thread : thread.slice(-PREVIEW_MESSAGES);
  const hidden = thread.length - shown.length;
  return (
    <li
      className="relative flex items-start gap-2 pb-5 pl-0 last:pb-1"
      data-testid="interaction-entry"
      data-voice={entry.voice}
      data-contact={entry.contactId ?? ""}
    >
      {last ? null : (
        <span
          aria-hidden="true"
          className="absolute top-0 bottom-0 left-2.5 w-px -translate-x-1/2 bg-border"
        />
      )}
      <ChannelMarker channel={entry.channel} kind={entry.kind} label={markerLabel} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm">
              <EntryTitle entry={entry} person={person} kind={kindLabel(entry.kind)} />
            </p>
            {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            {reply ? (
              <ReplyAction
                channel={reply.channel}
                options={reply.options}
                used={reply.used}
                label={answer ? replyLabel(reply.channel) : openLabel(reply.channel)}
                variant={answer ? "outline" : "ghost"}
                gmail={gmail}
                {...(pickerOpen ? { defaultOpen: true } : {})}
              />
            ) : null}
            <time
              className="text-xs text-muted-foreground tabular-nums"
              dateTime={entry.at}
              title={new Date(entry.at).toLocaleString()}
            >
              {clock(entry.at, locale)}
            </time>
          </div>
        </div>
        {first && entry.voice !== "event" ? (
          <div
            className={cn(
              "group/message mt-1.5 flex items-center gap-1",
              entry.voice === "workspace" && "flex-row-reverse",
            )}
          >
            <p
              className={cn(
                "line-clamp-3 w-fit max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px] whitespace-pre-line",
                entry.voice === "workspace" ? MINE : THEIRS,
              )}
            >
              {first.note}
            </p>
            <FlipButton note={first} onFlip={onFlip} />
          </div>
        ) : first ? (
          <p className="mt-1 line-clamp-3 text-[13px] whitespace-pre-line text-muted-foreground">
            {first.note}
          </p>
        ) : null}
        {conversation ? (
          <>
            <ul
              id={detailId}
              data-testid="interaction-messages"
              className={cn(
                "mt-2 flex flex-col gap-1.5",
                open && "max-h-80 overflow-y-auto rounded-lg bg-muted/40 p-2.5",
              )}
            >
              {shown.map((note) => (
                <NoteBubble
                  key={note.id}
                  note={note}
                  locale={locale}
                  mine={note.voice === "workspace"}
                  speaker={
                    note.voice === "workspace"
                      ? note.author?.kind === "bot"
                        ? note.author.name
                        : you
                      : person
                  }
                  quiet
                  {...(onFlip ? { onFlip } : {})}
                />
              ))}
            </ul>
            {hidden > 0 || open ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={detailId}
                onClick={() => setOpen((current) => !current)}
                className="mt-1.5 inline-flex items-center gap-1 rounded-md text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronDown
                  size={14}
                  strokeWidth={1.8}
                  aria-hidden="true"
                  className={cn("transition-transform", open && "rotate-180")}
                />
                {open ? (
                  <Trans>Show the latest only</Trans>
                ) : (
                  <Trans>Show the whole conversation ({entry.notes.length})</Trans>
                )}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The touches with the account as a timeline inside a frame that scrolls, so a long relationship does not stretch the
 * page. Days are pinned while their entries scroll, a chat is one entry that opens to its messages, and a reply carries
 * the button that opens the conversation where it happened.
 */
export function InteractionTimeline({
  interactions,
  contacts,
  sources = [],
  gmail = false,
  pickerOpenFor,
  onFlip,
}: {
  interactions: Interaction[];
  contacts: Contact[];
  /** Moves a bridged message to the other side. */
  onFlip?: (id: string) => Promise<void>;
  /** The person has Gmail connected, so writing an e-mail opens it. */
  gmail?: boolean;
  /** Preview only: the entry whose address picker starts open. */
  pickerOpenFor?: string;
  /** A connector that a record came from. Drawn with ConnectorMark, same size as a channel, no plate. */
  sources?: readonly { name: string; slug: string }[];
}) {
  const { t } = useLingui();
  const dayLabel = useDayLabel();
  const days = useMemo(() => buildTimeline(interactions, contacts), [interactions, contacts]);
  const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts]);
  return (
    <section
      aria-label={t`Interactions`}
      data-testid="interaction-timeline"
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
      {days.map((day) => (
        <section key={day.day} aria-label={dayLabel(day)}>
          <h3 className="sticky top-0 z-2 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-2 text-xs font-medium text-muted-foreground backdrop-blur-sm">
            <span className="capitalize">{dayLabel(day)}</span>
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
                gmail={gmail}
                {...(onFlip ? { onFlip } : {})}
                {...(pickerOpenFor === entry.id ? { pickerOpen: true } : {})}
              />
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}
