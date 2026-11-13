import type {
  Contact,
  Interaction,
  InteractionAuthor,
  InteractionChannel,
  InteractionKind,
} from "@althius/contracts";
import { inferredChannel } from "./contact-links";

/** A run of messages with the same person, on the same channel, close together, shown as one conversation. */
const SESSION_GAP_MS = 3 * 60 * 60 * 1000;

/** Who spoke. A call or a meeting is an event, not one side of a conversation. */
export type TimelineVoice = "workspace" | "person" | "both" | "event";

export interface TimelineNote {
  id: string;
  at: string;
  note: string;
  /** The side that wrote this note. */
  voice: Exclude<TimelineVoice, "both">;
  /** Who wrote it down, when it was a person or a bot of the workspace. */
  author: InteractionAuthor | null;
  /** A message that came in through a bridge can be moved to the other side by hand. */
  origin: Interaction["origin"] | null;
}

export interface TimelineEntry {
  /** The newest touch of the entry, so the entry has a stable id while it grows. */
  id: string;
  /** The newest touch's kind. A conversation may hold both sides; `voice` says so. */
  kind: InteractionKind;
  channel: InteractionChannel | null;
  contactId: string | null;
  /** When the newest touch happened. */
  at: string;
  /** When the oldest touch in the entry happened, so a session stays inside its gap. */
  earliestAt: string;
  /** Workspace (you or a bot), the person, both sides of a conversation, or an event. */
  voice: TimelineVoice;
  /** Every touch the entry holds with a note, newest first. */
  notes: TimelineNote[];
  /** How many touches the entry stands for. */
  count: number;
  /** The address the newest touch used, so "open" opens that very conversation. */
  address: string | null;
  /** Who wrote the newest touch down; a manual one says so. */
  origin: Interaction["origin"] | null;
  /** The person or the bot of the workspace that wrote the newest touch down. */
  author: InteractionAuthor | null;
}

export interface TimelineDay {
  /** The day in the reader's time zone, `YYYY-MM-DD`. */
  day: string;
  /** Midday of that day, for writing its name. */
  date: Date;
  entries: TimelineEntry[];
  /** How many touches the day holds, not how many entries. */
  count: number;
}

const dayOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Chat messages merge across both directions; an e-mail, a call or a meeting is an event of its own. */
const isMessage = (kind: InteractionKind) => kind === "message_received" || kind === "message_sent";

function voiceOf(kind: InteractionKind): Exclude<TimelineVoice, "both"> {
  if (kind === "email_sent" || kind === "message_sent") return "workspace";
  if (kind === "email_received" || kind === "message_received") return "person";
  return "event";
}

function noteOf(
  interaction: Interaction,
  note: string,
  voice: Exclude<TimelineVoice, "both">,
): TimelineNote {
  return {
    id: interaction.id,
    at: interaction.occurredAt,
    note,
    voice,
    author: interaction.author ?? null,
    origin: interaction.origin ?? null,
  };
}

function mergeVoice(current: TimelineVoice, next: Exclude<TimelineVoice, "both">): TimelineVoice {
  if (current === "both" || current === next) return current;
  if (current === "event") return next;
  if (next === "event") return current;
  return "both";
}

/**
 * The touches as a timeline: days newest first, and inside each day the entries newest first. A back and forth that
 * took a hundred touches reads as a few entries, each opening to its messages, so the history stays the size of the
 * relationship and not of the chat. Messages you sent and messages the person sent share one entry when they are the
 * same conversation.
 */
export function buildTimeline(
  interactions: readonly Interaction[],
  contacts: readonly Contact[],
): TimelineDay[] {
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  const sorted = [...interactions].sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || b.id.localeCompare(a.id),
  );
  const days: TimelineDay[] = [];
  for (const interaction of sorted) {
    const at = new Date(interaction.occurredAt);
    const day = dayOf(at);
    const channel =
      interaction.channel ??
      inferredChannel(interaction.kind, byId.get(interaction.contactId ?? ""));
    let group = days.at(-1);
    if (!group || group.day !== day) {
      group = {
        day,
        date: new Date(at.getFullYear(), at.getMonth(), at.getDate(), 12),
        entries: [],
        count: 0,
      };
      days.push(group);
    }
    group.count += 1;
    const previous = group.entries.at(-1);
    const note = interaction.note?.trim();
    const voice = voiceOf(interaction.kind);
    const joins =
      previous &&
      isMessage(interaction.kind) &&
      isMessage(previous.kind) &&
      previous.contactId === interaction.contactId &&
      previous.channel === channel &&
      Date.parse(previous.earliestAt) - at.getTime() <= SESSION_GAP_MS;
    if (joins && previous) {
      previous.count += 1;
      previous.earliestAt = interaction.occurredAt;
      previous.voice = mergeVoice(previous.voice, voice);
      if (note) previous.notes.push(noteOf(interaction, note, voice));
    } else {
      group.entries.push({
        id: interaction.id,
        kind: interaction.kind,
        channel,
        contactId: interaction.contactId,
        at: interaction.occurredAt,
        earliestAt: interaction.occurredAt,
        voice,
        notes: note ? [noteOf(interaction, note, voice)] : [],
        count: 1,
        address: interaction.address ?? null,
        origin: interaction.origin ?? null,
        author: interaction.author ?? null,
      });
    }
  }
  return days;
}
