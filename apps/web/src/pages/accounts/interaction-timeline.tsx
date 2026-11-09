import type { Contact, Interaction, InteractionChannel, InteractionKind } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { replyLink } from "../../lib/accounts/contact-links";
import type {
  TimelineDay,
  TimelineEntry,
  TimelineNote,
} from "../../lib/accounts/interaction-timeline";
import { buildTimeline } from "../../lib/accounts/interaction-timeline";
import { ChannelMark } from "../sequences/channel-mark";
import { MeetingScribble, PhoneScribble, TIMELINE_MARK } from "./timeline-marks";

/** What each kind of touch is called, and who it was by: the reader sees "Message received" under the person. */
export function useKindLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionKind, string> = {
    email_sent: t`Email sent`,
    email_received: t`Email received`,
    message_received: t`Message received`,
    message_sent: t`Message sent`,
    call: t`Call`,
    meeting: t`Meeting`,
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
 * Channel rows in Sequences pass `<ChannelMark channel={channel} />` (20px) or `size={18}` in a
 * preview. The pencil hatch on that mark only starts at 40px, so the rail uses that size. The
 * backing is the page surface, so the timeline line can run behind the drawing without a tile.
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
  return (
    <span
      role="img"
      aria-label={label}
      className="relative z-1 grid size-10 shrink-0 place-items-center bg-background"
    >
      {sequence ? (
        <ChannelMark channel={sequence} size={TIMELINE_MARK} />
      ) : call ? (
        <PhoneScribble />
      ) : (
        <MeetingScribble />
      )}
    </span>
  );
}

function NoteBubble({
  note,
  speaker,
  mine,
  locale,
}: {
  note: TimelineNote;
  speaker: string;
  mine: boolean;
  locale?: string;
}) {
  return (
    <li
      data-speaker={mine ? "workspace" : "person"}
      className={cn(
        "flex w-fit max-w-[85%] flex-col gap-0.5 rounded-2xl px-3 py-1.5",
        mine ? cn("self-end", MINE) : cn("self-start", THEIRS),
      )}
    >
      {speaker ? (
        <span className={cn("text-xs font-medium", mine && "opacity-80")}>{speaker}</span>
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

function Entry({
  entry,
  contact,
  last,
}: {
  entry: TimelineEntry;
  contact: Contact | undefined;
  last: boolean;
}) {
  const { t, i18n } = useLingui();
  const kindLabel = useKindLabel();
  const channelLabel = useChannelLabel();
  const replyLabel = useReplyLabel();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const received = entry.kind === "message_received" || entry.kind === "email_received";
  const reply = received ? replyLink(entry.kind, entry.channel, contact) : null;
  const first = entry.notes.length === 1 ? entry.notes[0] : undefined;
  const many = entry.count > 1;
  const expandable = entry.notes.length > 1;
  const person = contact?.name ?? "";
  const you = t`You`;
  const locale = i18n?.locale;
  const meta = [
    entry.channel ? channelLabel(entry.channel) : null,
    many ? t`${entry.count} messages` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const markerLabel = entry.channel ? channelLabel(entry.channel) : kindLabel(entry.kind);
  // Oldest first, so a conversation reads downward to the latest line.
  const thread = [...entry.notes].reverse();
  return (
    <li
      className="relative flex items-start gap-2 pb-5 pl-0 last:pb-1"
      data-testid="interaction-entry"
      data-voice={entry.voice}
    >
      {last ? null : (
        <span
          aria-hidden="true"
          className="absolute top-0 bottom-0 left-5 w-px -translate-x-1/2 bg-border"
        />
      )}
      <ChannelMarker channel={entry.channel} kind={entry.kind} label={markerLabel} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm">
              {entry.voice === "both" ? (
                <span className="font-medium">{person ? t`You and ${person}` : you}</span>
              ) : entry.voice === "workspace" ? (
                <>
                  <span className="font-medium">{you} </span>
                  <span className="text-muted-foreground">{kindLabel(entry.kind)}</span>
                </>
              ) : (
                <>
                  {person ? <span className="font-medium">{person} </span> : null}
                  <span className={person ? "text-muted-foreground" : undefined}>
                    {kindLabel(entry.kind)}
                  </span>
                </>
              )}
            </p>
            {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            {reply ? (
              <Button
                variant="outline"
                size="sm"
                render={
                  <a
                    href={reply.href}
                    target={
                      reply.channel === "email" || reply.channel === "phone" ? undefined : "_blank"
                    }
                    rel="noopener noreferrer"
                  />
                }
              >
                {replyLabel(reply.channel)}
                <ArrowUpRight aria-hidden="true" />
              </Button>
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
          <p
            className={cn(
              "mt-1.5 line-clamp-3 w-fit max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px] whitespace-pre-line",
              entry.voice === "workspace" ? cn("ml-auto", MINE) : THEIRS,
            )}
          >
            {first.note}
          </p>
        ) : first ? (
          <p className="mt-1 line-clamp-3 text-[13px] whitespace-pre-line text-muted-foreground">
            {first.note}
          </p>
        ) : null}
        {expandable ? (
          <>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={detailId}
              onClick={() => setOpen((current) => !current)}
              className="mt-1 inline-flex items-center gap-1 rounded-md text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ChevronDown
                size={14}
                strokeWidth={1.8}
                aria-hidden="true"
                className={cn("transition-transform", open && "rotate-180")}
              />
              {open ? <Trans>Hide messages</Trans> : <Trans>Show messages</Trans>}
            </button>
            {open ? (
              <ul
                id={detailId}
                data-testid="interaction-messages"
                className="mt-2 flex max-h-64 flex-col gap-1.5 overflow-y-auto rounded-lg bg-muted/40 p-2.5"
              >
                {thread.map((note) => (
                  <NoteBubble
                    key={note.id}
                    note={note}
                    locale={locale}
                    mine={note.voice === "workspace"}
                    speaker={note.voice === "workspace" ? you : person}
                  />
                ))}
              </ul>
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
}: {
  interactions: Interaction[];
  contacts: Contact[];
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
              <span className="grid size-10 shrink-0 place-items-center bg-background">
                <ConnectorMark name={source.name} slug={source.slug} size={TIMELINE_MARK} />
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
              />
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}
