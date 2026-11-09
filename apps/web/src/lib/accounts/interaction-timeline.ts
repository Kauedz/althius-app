import type { Contact, Interaction, InteractionChannel, InteractionKind } from "@althius/contracts";
import { inferredChannel } from "./contact-links";

/** A run of messages with the same person, on the same channel, close together, shown as one conversation. */
const SESSION_GAP_MS = 3 * 60 * 60 * 1000;

export interface TimelineEntry {
  /** The newest touch of the entry, so the entry has a stable id while it grows. */
  id: string;
  kind: InteractionKind;
  channel: InteractionChannel | null;
  contactId: string | null;
  /** When the newest touch happened. */
  at: string;
  /** Every touch the entry holds with a note, newest first. */
  notes: { id: string; at: string; note: string }[];
  /** How many touches the entry stands for. */
  count: number;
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

/** Messages of a conversation merge; an e-mail, a call or a meeting is an event of its own. */
const isMessage = (kind: InteractionKind) => kind === "message_received" || kind === "message_sent";

/**
 * The touches as a timeline: days newest first, and inside each day the entries newest first. A back and forth that
 * took a hundred touches reads as a few entries, each opening to its messages, so the history stays the size of the
 * relationship and not of the chat.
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
    const joins =
      previous &&
      isMessage(interaction.kind) &&
      previous.kind === interaction.kind &&
      previous.contactId === interaction.contactId &&
      previous.channel === channel &&
      Date.parse(previous.notes.at(-1)?.at ?? previous.at) - at.getTime() <= SESSION_GAP_MS;
    if (joins && previous) {
      previous.count += 1;
      if (note) previous.notes.push({ id: interaction.id, at: interaction.occurredAt, note });
    } else {
      group.entries.push({
        id: interaction.id,
        kind: interaction.kind,
        channel,
        contactId: interaction.contactId,
        at: interaction.occurredAt,
        notes: note ? [{ id: interaction.id, at: interaction.occurredAt, note }] : [],
        count: 1,
      });
    }
  }
  return days;
}
