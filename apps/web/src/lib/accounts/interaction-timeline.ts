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

/** Who spoke. Each timeline entry belongs to one side (`workspace` or `person`) or is an event, never mixed. */
export type TimelineVoice = "workspace" | "person" | "event";

export interface TimelineNote {
  id: string;
  at: string;
  note: string;
  /** The side that wrote this note. */
  voice: TimelineVoice;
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
  /** Audio metadata when this entry carries a call recording or voice message. */
  audio?: Interaction["audio"] | null;
  /** Local Whisper transcript and client-model call summary, when present. */
  callAnalysis?: Interaction["callAnalysis"] | null;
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

function voiceOf(kind: InteractionKind): TimelineVoice {
  if (kind === "email_sent" || kind === "message_sent") return "workspace";
  if (kind === "email_received" || kind === "message_received") return "person";
  return "event";
}

function noteOf(interaction: Interaction, note: string, voice: TimelineVoice): TimelineNote {
  return {
    id: interaction.id,
    at: interaction.occurredAt,
    note,
    voice,
    author: interaction.author ?? null,
    origin: interaction.origin ?? null,
  };
}

function sameAuthor(a: InteractionAuthor | null, b: InteractionAuthor | null | undefined): boolean {
  return (a?.kind ?? null) === (b?.kind ?? null) && (a?.name ?? null) === (b?.name ?? null);
}

/**
 * The touches as a timeline: days newest first, and inside each day the entries newest first. Consecutive messages
 * from the same speaker on the same channel close together group into one entry, while sent and received messages
 * always stay separate so your outreach and the contact's replies are never mixed.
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
      previous.voice === voice &&
      sameAuthor(previous.author, interaction.author) &&
      previous.contactId === interaction.contactId &&
      previous.channel === channel &&
      Date.parse(previous.earliestAt) - at.getTime() <= SESSION_GAP_MS;
    if (joins && previous) {
      previous.count += 1;
      previous.earliestAt = interaction.occurredAt;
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
        ...(interaction.audio ? { audio: interaction.audio } : {}),
        ...(interaction.callAnalysis ? { callAnalysis: interaction.callAnalysis } : {}),
      });
    }
  }
  return days;
}
