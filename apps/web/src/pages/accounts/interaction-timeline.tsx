import type { Contact, Interaction, InteractionChannel, InteractionKind } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  CalendarCheck,
  ChevronDown,
  Mail,
  MessageCircle,
  Phone,
  Send,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { replyLink } from "../../lib/accounts/contact-links";
import {
  buildTimeline,
  type TimelineDay,
  type TimelineEntry,
} from "../../lib/accounts/interaction-timeline";

const KIND_ICONS: Record<InteractionKind, LucideIcon> = {
  email_sent: Send,
  email_received: Mail,
  message_sent: Send,
  message_received: MessageCircle,
  call: Phone,
  meeting: CalendarCheck,
};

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

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function useDayLabel() {
  const { t } = useLingui();
  return (day: TimelineDay) => {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
    const same = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (same(day.date, today)) return t`Today`;
    if (same(day.date, yesterday)) return t`Yesterday`;
    return day.date.toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(day.date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    });
  };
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
  const { t } = useLingui();
  const kindLabel = useKindLabel();
  const channelLabel = useChannelLabel();
  const replyLabel = useReplyLabel();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const Icon = KIND_ICONS[entry.kind];
  const received = entry.kind === "message_received" || entry.kind === "email_received";
  const reply = received ? replyLink(entry.kind, entry.channel, contact) : null;
  const first = entry.notes.length === 1 ? entry.notes[0] : undefined;
  const many = entry.count > 1;
  const expandable = entry.notes.length > 1;
  const meta = [
    entry.channel ? channelLabel(entry.channel) : null,
    many ? t`${entry.count} messages` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="relative flex gap-3 pb-5 pl-0 last:pb-1" data-testid="interaction-entry">
      {last ? null : (
        <span aria-hidden="true" className="absolute top-8 bottom-0 left-[13px] w-px bg-border" />
      )}
      <span
        aria-hidden="true"
        className={cn(
          "relative z-1 grid size-7 shrink-0 place-items-center rounded-full border border-border bg-background text-muted-foreground",
          received && "border-primary/40 text-primary",
        )}
      >
        <Icon size={14} strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm">
              {contact ? <span className="font-medium">{contact.name} </span> : null}
              <span className={contact ? "text-muted-foreground" : undefined}>
                {kindLabel(entry.kind)}
              </span>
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
              {clock(entry.at)}
            </time>
          </div>
        </div>
        {first ? (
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
                className="mt-2 flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg bg-muted/40 p-2.5"
              >
                {entry.notes.map((note) => (
                  <li key={note.id} className="flex gap-2 text-[13px]">
                    <time
                      dateTime={note.at}
                      className="shrink-0 text-xs text-muted-foreground tabular-nums"
                    >
                      {clock(note.at)}
                    </time>
                    <span className="min-w-0 whitespace-pre-line">{note.note}</span>
                  </li>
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
}: {
  interactions: Interaction[];
  contacts: Contact[];
}) {
  const { t } = useLingui();
  const dayLabel = useDayLabel();
  const days = useMemo(() => buildTimeline(interactions, contacts), [interactions, contacts]);
  const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts]);
  return (
    <div
      role="region"
      aria-label={t`Interactions`}
      data-testid="interaction-timeline"
      className="rk-scroll max-h-[28rem] overflow-y-auto rounded-xl border border-border bg-card/40"
    >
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
    </div>
  );
}
