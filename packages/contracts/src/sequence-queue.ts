import { brazilHolidayOn } from "./brazil-holidays.js";
import {
  clampWindow,
  localClock,
  parseClockMinutes,
  type SequenceSchedule,
} from "./sequence-schedule.js";
import type { LinkedinKind, SequenceChannel } from "./sequences.js";

/**
 * What counts against an account's limits. A LinkedIn connection request and a LinkedIn message are counted apart
 * because LinkedIn limits them apart.
 */
export type SendCategory = "whatsapp" | "email" | "linkedin_invite" | "linkedin_message";

/**
 * How much one connected account may send, and how far apart. These are cautious starting values meant to keep an
 * account from being flagged, not rules published by the platforms; the pause is stretched a little at random so a
 * run of sends does not look like a machine. Change them here and nowhere else.
 */
export const SEND_LIMITS: Record<
  SendCategory,
  { daily: number; weekly?: number; minGapMinutes: number }
> = {
  whatsapp: { daily: 30, minGapMinutes: 4 },
  email: { daily: 100, minGapMinutes: 1 },
  linkedin_invite: { daily: 20, weekly: 100, minGapMinutes: 3 },
  linkedin_message: { daily: 40, minGapMinutes: 3 },
};

/** The connected account a category is sent from: the two LinkedIn categories share one. */
export function accountOf(category: SendCategory): "whatsapp" | "email" | "linkedin" {
  return category === "linkedin_invite" || category === "linkedin_message" ? "linkedin" : category;
}

export function sendCategory(channel: SequenceChannel, linkedinKind: LinkedinKind): SendCategory {
  if (channel === "linkedin") {
    return linkedinKind === "message" ? "linkedin_message" : "linkedin_invite";
  }
  return channel;
}

/** Why a step waits or was pushed later. The screen words each code; none of them is shown as it is. */
export type WaitReason =
  | "holiday"
  | "on_holiday"
  | "daily_limit"
  | "weekly_limit"
  | "sequence_daily_limit"
  | "no_slot"
  // Blocked by what the step needs rather than by the calendar:
  | "no_contact"
  | "unreachable"
  | "missing_variable"
  | "no_account"
  | "send_failed"
  // A step of a tree waits for the person to say how the question before it turned out:
  | "awaiting_answer";

export interface QueueStep {
  id: string;
  order: number;
  delayDays: number;
  category: SendCategory;
  status: "pending" | "sent" | "skipped";
  sentAt: Date | null;
  /** The step cannot go out for a reason the calendar cannot fix. */
  blocked?: { reason: WaitReason; detail?: string } | undefined;
}

export interface QueueSequence {
  id: string;
  approvedAt: Date;
  schedule: SequenceSchedule;
  steps: QueueStep[];
}

export interface PlannedStep {
  scheduledAt: Date | null;
  /** What pushed it later, or blocked it; null when it simply goes at the first moment it can. */
  reason: WaitReason | null;
  detail?: string | undefined;
}

/** A limit that held a send back, so someone can be told. */
export interface LimitHit {
  category: SendCategory;
  scope: "day" | "week";
  /** The local day it happened on, "YYYY-MM-DD". */
  day: string;
}

const DAY_MS = 86_400_000;
const HORIZON_DAYS = 120;

function shiftDay(day: string, days: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** ISO weekday of a "YYYY-MM-DD" date: Monday is 1, Sunday is 7. */
function weekdayOf(day: string): number {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

function offsetAt(timezone: string, instant: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  const wall = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  );
  return wall - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant a wall clock ("YYYY-MM-DD" and "HH:MM", or minutes since midnight) reads in a zone. */
export function zonedInstant(timezone: string, day: string, time: string | number): Date {
  const minutes = typeof time === "number" ? time : parseClockMinutes(time);
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  // The offset depends on the instant, which depends on the offset: two rounds settle it, even across a change.
  let instant = new Date(wall - offsetAt(timezone, new Date(wall)));
  instant = new Date(wall - offsetAt(timezone, instant));
  return instant;
}

/** A number in [0, 1) that is the same for the same text, so the "random" pause is the same every time. */
function steady(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

type Send = { at: Date; category: SendCategory };

interface Cursor {
  sequence: QueueSequence;
  /** Index of the next step to plan in `pending`. */
  pending: QueueStep[];
  index: number;
  ready: Date;
  /** This sequence's own sends so far, for its daily limit and its pause. */
  own: Date[];
}

/** The window a sequence may send in: its own, cut to the hours of the day. Null when nothing is left. */
function windowOf(schedule: SequenceSchedule) {
  const clamped = clampWindow(schedule.windowStart, schedule.windowEnd);
  return clamped
    ? { start: parseClockMinutes(clamped.windowStart), end: parseClockMinutes(clamped.windowEnd) }
    : null;
}

/** Whether the sequence sends on this local day: a chosen weekday, and a holiday only if it is allowed to. */
function sendsOn(day: string, schedule: SequenceSchedule): { ok: boolean; holiday?: string } {
  if (!schedule.days.includes(weekdayOf(day))) return { ok: false };
  const holiday = brazilHolidayOn(day);
  if (holiday?.kind === "holiday") {
    return schedule.sendOnHolidays
      ? { ok: true, holiday: holiday.name }
      : { ok: false, holiday: holiday.name };
  }
  return { ok: true };
}

/** When a step that waits `delayDays` sending days after `base` becomes ready. */
function readyAfter(base: Date, delayDays: number, schedule: SequenceSchedule): Date {
  if (delayDays <= 0) return base;
  const window = windowOf(schedule);
  let day = localClock(base, schedule.timezone).day;
  let left = delayDays;
  for (let guard = 0; guard < HORIZON_DAYS && left > 0; guard++) {
    day = shiftDay(day, 1);
    if (sendsOn(day, schedule).ok) left -= 1;
  }
  return zonedInstant(schedule.timezone, day, window?.start ?? 9 * 60);
}

/**
 * The one agenda of everything a connected account will send: every active sequence of the same sender, planned
 * together, so two sequences never land on the same minute and the account's own limits hold across all of them.
 *
 * Sequences are served oldest approval first. A step goes at the first moment its sequence allows (its sending
 * days, never on a holiday unless it says so, its window cut to 07:00 to 22:00, its daily cap and its pause) and the
 * account allows (its daily and weekly limits and the pause between sends, stretched by a steady amount). A step
 * the calendar cannot fix, such as one with no contact, gets no time and a reason, and holds only its own sequence.
 *
 * `history` is what the account already sent in the last week or so, across every sequence and by hand. The same
 * input always gives the same agenda.
 */
export function planSenderQueue(input: {
  now: Date;
  sequences: QueueSequence[];
  history: Send[];
}): { steps: Map<string, PlannedStep>; limitHits: LimitHit[] } {
  const { now } = input;
  const steps = new Map<string, PlannedStep>();
  const limitHits: LimitHit[] = [];
  const hit = (value: LimitHit) => {
    if (
      !limitHits.some(
        (known) =>
          known.category === value.category &&
          known.scope === value.scope &&
          known.day === value.day,
      )
    ) {
      limitHits.push(value);
    }
  };
  const sends: Send[] = [...input.history];

  const cursors: Cursor[] = [];
  for (const sequence of [...input.sequences].sort(
    (a, b) => a.approvedAt.getTime() - b.approvedAt.getTime() || a.id.localeCompare(b.id),
  )) {
    const ordered = [...sequence.steps].sort((a, b) => a.order - b.order);
    const pending = ordered.filter((step) => step.status === "pending");
    if (pending.length === 0) continue;
    const sentTimes = ordered.flatMap((step) =>
      step.status === "sent" && step.sentAt ? [step.sentAt] : [],
    );
    const lastSent =
      sentTimes.length > 0 ? new Date(Math.max(...sentTimes.map((d) => d.getTime()))) : null;
    const head = pending[0]!;
    const base = lastSent ?? sequence.approvedAt;
    cursors.push({
      sequence,
      pending,
      index: 0,
      ready: lastSent ? readyAfter(base, head.delayDays, sequence.schedule) : base,
      own: sentTimes,
    });
  }

  while (cursors.length > 0) {
    // The sequence whose next step is ready first; the older approval wins a tie (the list is in that order).
    let best = 0;
    for (let i = 1; i < cursors.length; i++) {
      if (cursors[i]!.ready.getTime() < cursors[best]!.ready.getTime()) best = i;
    }
    const cursor = cursors[best]!;
    const step = cursor.pending[cursor.index]!;
    const { schedule } = cursor.sequence;

    if (step.blocked) {
      steps.set(step.id, {
        scheduledAt: null,
        reason: step.blocked.reason,
        detail: step.blocked.detail,
      });
      // The steps after it wait for it, with nothing to say of their own.
      for (const later of cursor.pending.slice(cursor.index + 1)) {
        steps.set(later.id, { scheduledAt: null, reason: null });
      }
      cursors.splice(best, 1);
      continue;
    }

    const placed = place(step, cursor);
    steps.set(step.id, placed.planned);
    if (!placed.at) {
      for (const later of cursor.pending.slice(cursor.index + 1)) {
        steps.set(later.id, { scheduledAt: null, reason: null });
      }
      cursors.splice(best, 1);
      continue;
    }
    sends.push({ at: placed.at, category: step.category });
    cursor.own.push(placed.at);
    cursor.index += 1;
    const next = cursor.pending[cursor.index];
    if (!next) {
      cursors.splice(best, 1);
      continue;
    }
    cursor.ready = readyAfter(placed.at, next.delayDays, schedule);
  }

  function place(step: QueueStep, cursor: Cursor): { at: Date | null; planned: PlannedStep } {
    const { schedule } = cursor.sequence;
    const window = windowOf(schedule);
    const limits = SEND_LIMITS[step.category];
    const earliest = new Date(Math.max(cursor.ready.getTime(), now.getTime()));
    const first = localClock(earliest, schedule.timezone);
    const jitter = 1 + steady(step.id) * 0.5;
    const gapMinutes = Math.ceil(limits.minGapMinutes * jitter);
    let reason: WaitReason | null = null;
    let detail: string | undefined;
    const note = (code: WaitReason, text?: string) => {
      if (reason === null) {
        reason = code;
        detail = text;
      }
    };
    if (!window) return { at: null, planned: { scheduledAt: null, reason: "no_slot" } };

    for (let offset = 0; offset < HORIZON_DAYS; offset++) {
      const day = shiftDay(first.day, offset);
      const allowed = sendsOn(day, schedule);
      if (!allowed.ok) {
        if (allowed.holiday) note("holiday", allowed.holiday);
        continue;
      }
      let lower = Math.max(window.start, offset === 0 ? parseClockMinutes(first.time) : 0);
      const minutesOf = (at: Date) => parseClockMinutes(localClock(at, schedule.timezone).time);
      const onDay = (at: Date) => localClock(at, schedule.timezone).day === day;
      // The pause is between sends from the same connected account; an e-mail does not delay a WhatsApp message.
      const accountToday = sends.filter(
        (send) => onDay(send.at) && accountOf(send.category) === accountOf(step.category),
      );
      const lastAccount = accountToday.reduce((max, send) => Math.max(max, minutesOf(send.at)), -1);
      if (lastAccount >= 0) lower = Math.max(lower, lastAccount + gapMinutes);
      const ownToday = cursor.own.filter(onDay);
      const lastOwn = ownToday.reduce((max, at) => Math.max(max, minutesOf(at)), -1);
      if (lastOwn >= 0) lower = Math.max(lower, lastOwn + schedule.intervalMinutes);
      if (lower >= window.end) continue;
      if (ownToday.length >= schedule.dailyLimit) {
        note("sequence_daily_limit");
        continue;
      }
      if (accountToday.filter((send) => send.category === step.category).length >= limits.daily) {
        note("daily_limit");
        hit({ category: step.category, scope: "day", day });
        continue;
      }
      const at = zonedInstant(schedule.timezone, day, lower);
      if (limits.weekly !== undefined) {
        const since = at.getTime() - 7 * DAY_MS;
        const inWeek = sends.filter(
          (send) =>
            send.category === step.category &&
            send.at.getTime() > since &&
            send.at.getTime() <= at.getTime(),
        ).length;
        if (inWeek >= limits.weekly) {
          note("weekly_limit");
          hit({ category: step.category, scope: "week", day });
          continue;
        }
      }
      // Planned on a holiday because the sequence is allowed to: said, not hidden.
      if (allowed.holiday)
        return { at, planned: { scheduledAt: at, reason: "on_holiday", detail: allowed.holiday } };
      return { at, planned: { scheduledAt: at, reason, detail } };
    }
    return { at: null, planned: { scheduledAt: null, reason: reason ?? "no_slot", detail } };
  }

  return { steps, limitHits };
}
