import * as z from "zod";
import type { AccountStage } from "./accounts.js";
import { normalizeDomain } from "./accounts.js";
import { brazilHolidayOn } from "./brazil-holidays.js";
import { Id, IsoDate } from "./ids.js";
import { localClock, parseClockMinutes } from "./sequence-schedule.js";

/** Status of a scheduled meeting booked via a workspace booking calendar. */
export const BOOKING_STATUSES = ["scheduled", "cancelled", "no_show", "done"] as const;
export const BookingStatusSchema = z.enum(BOOKING_STATUSES);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

/** Public URL prefixes shared between the web SPA and API routes. */
export const BOOKING_PUBLIC_PATH_PREFIX = "/agendar";
export const BOOKING_API_PATH_PREFIX = "/api/b";

/** Slug format aligned with public page discipline (URL-safe, no path traversal). */
export const BOOKING_SLUG_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
export const BOOKING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,80}$/;

/** Grace period after `endsAt` before the worker automatically marks an untouched meeting as `no_show`. */
export const NO_SHOW_GRACE_MINUTES = 15;

/** Reminder lead times (in hours) sent transactionally before `startsAt`. */
export const BOOKING_REMINDER_24H_HOURS = 24;
export const BOOKING_REMINDER_1H_HOURS = 1;

/** Stages strictly prior to `meeting` that advance automatically when a prospect books. */
export const BOOKING_PRE_MEETING_STAGES: ReadonlySet<AccountStage> = new Set([
  "discovery",
  "hot",
  "fit",
  "reaching_out",
  "replied",
]);

/**
 * Only accounts in pre-meeting funnel stages advance automatically to `meeting`.
 * `discarded` and `in_crm` (as well as accounts already in `meeting`) are never moved automatically.
 */
export function shouldAdvanceStageOnBooking(stage: AccountStage): boolean {
  return BOOKING_PRE_MEETING_STAGES.has(stage);
}

export function isValidIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const ClockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const SafeMeetingUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }, "Use an http:// or https:// meeting link");

export function isValidMeetingUrl(value: string): boolean {
  return SafeMeetingUrlSchema.safeParse(value).success;
}

/** Supported external calendar providers connected per user via Composio. */
export const EXTERNAL_CALENDAR_PROVIDERS = ["googlecalendar", "outlook"] as const;
export const ExternalCalendarProviderSchema = z.enum(EXTERNAL_CALENDAR_PROVIDERS);
export type ExternalCalendarProvider = z.infer<typeof ExternalCalendarProviderSchema>;

const TimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidIanaTimezone, "Unknown time zone");

const AvailableDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .max(7)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));

export const BOOKING_SLUG_SCHEMA = z
  .string()
  .trim()
  .regex(BOOKING_SLUG_PATTERN, "Slug must be 8–64 URL-safe characters");

export const BookingHostSchema = z.object({
  userId: Id,
  name: z.string(),
});
export type BookingHost = z.infer<typeof BookingHostSchema>;

export const BookingCalendarSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string(),
  description: z.string().nullable(),
  slug: z.string(),
  active: z.boolean(),
  durationMinutes: z.number().int().min(10).max(240),
  bufferMinutes: z.number().int().min(0).max(120),
  timezone: z.string(),
  minNoticeMinutes: z.number().int().min(0).max(43_200),
  maxAdvanceDays: z.number().int().min(1).max(180),
  availableDays: z.array(z.number().int().min(1).max(7)),
  windowStart: z.string(),
  windowEnd: z.string(),
  skipBrazilHolidays: z.boolean(),
  meetingUrl: z.string().nullable(),
  hostUserIds: z.array(Id),
  hosts: z.array(BookingHostSchema),
  roundRobinCursor: z.number().int().nonnegative(),
  sendEmailReminders: z.boolean(),
  sendWhatsappReminders: z.boolean(),
  publicPath: z.string(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type BookingCalendar = z.infer<typeof BookingCalendarSchema>;

export const CreateBookingCalendarInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullable().optional(),
    slug: BOOKING_SLUG_SCHEMA.optional(),
    active: z.boolean().default(true),
    durationMinutes: z.number().int().min(10).max(240).default(30),
    bufferMinutes: z.number().int().min(0).max(120).default(10),
    timezone: TimezoneSchema.default("America/Sao_Paulo"),
    minNoticeMinutes: z.number().int().min(0).max(43_200).default(120),
    maxAdvanceDays: z.number().int().min(1).max(180).default(30),
    availableDays: AvailableDaysSchema.default([1, 2, 3, 4, 5]),
    windowStart: ClockSchema.default("09:00"),
    windowEnd: ClockSchema.default("18:00"),
    skipBrazilHolidays: z.boolean().default(true),
    meetingUrl: SafeMeetingUrlSchema.nullable().optional(),
    hostUserIds: z.array(Id).min(1).max(25).optional(),
    sendEmailReminders: z.boolean().default(true),
    sendWhatsappReminders: z.boolean().default(false),
  })
  .refine((data) => data.windowStart < data.windowEnd, {
    message: "Window end must be after window start",
    path: ["windowEnd"],
  });
export type CreateBookingCalendarInput = z.infer<typeof CreateBookingCalendarInput>;

export const UpdateBookingCalendarInput = z
  .object({
    id: Id,
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    slug: BOOKING_SLUG_SCHEMA.optional(),
    active: z.boolean().optional(),
    durationMinutes: z.number().int().min(10).max(240).optional(),
    bufferMinutes: z.number().int().min(0).max(120).optional(),
    timezone: TimezoneSchema.optional(),
    minNoticeMinutes: z.number().int().min(0).max(43_200).optional(),
    maxAdvanceDays: z.number().int().min(1).max(180).optional(),
    availableDays: AvailableDaysSchema.optional(),
    windowStart: ClockSchema.optional(),
    windowEnd: ClockSchema.optional(),
    skipBrazilHolidays: z.boolean().optional(),
    meetingUrl: SafeMeetingUrlSchema.nullable().optional(),
    hostUserIds: z.array(Id).min(1).max(25).optional(),
    sendEmailReminders: z.boolean().optional(),
    sendWhatsappReminders: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.windowStart === undefined ||
      data.windowEnd === undefined ||
      data.windowStart < data.windowEnd,
    {
      message: "Window end must be after window start",
      path: ["windowEnd"],
    },
  );
export type UpdateBookingCalendarInput = z.infer<typeof UpdateBookingCalendarInput>;

export const DeleteBookingCalendarInput = z.object({ id: Id });
export type DeleteBookingCalendarInput = z.infer<typeof DeleteBookingCalendarInput>;

export const MeetingBookingSchema = z.object({
  id: Id,
  spaceId: Id,
  calendarId: Id,
  calendarName: z.string(),
  calendarSlug: z.string(),
  title: z.string().nullable().optional(),
  hostUserId: Id,
  hostName: z.string(),
  accountId: Id.nullable(),
  accountName: z.string().nullable(),
  contactId: Id.nullable(),
  contactName: z.string().nullable(),
  interactionId: Id.nullable(),
  guestName: z.string(),
  guestEmail: z.string(),
  guestCompany: z.string(),
  guestPhone: z.string().nullable(),
  notes: z.string().nullable(),
  startsAt: IsoDate,
  endsAt: IsoDate,
  timezone: z.string(),
  meetingUrl: z.string().nullable(),
  externalEventId: z.string().nullable().optional(),
  externalProvider: ExternalCalendarProviderSchema.nullable().optional(),
  status: BookingStatusSchema,
  cancelReason: z.string().nullable(),
  confirmationSentAt: IsoDate.nullable(),
  reminder24hSentAt: IsoDate.nullable(),
  reminder1hSentAt: IsoDate.nullable(),
  noShowDetectedAt: IsoDate.nullable(),
  cancelledAt: IsoDate.nullable(),
  completedAt: IsoDate.nullable(),
  createdAt: IsoDate,
});
export type MeetingBooking = z.infer<typeof MeetingBookingSchema>;

export const CreateInternalBookingInput = z.object({
  title: z.string().trim().min(1).max(160),
  calendarId: Id.optional(),
  accountId: Id.nullable().optional(),
  contactId: Id.nullable().optional(),
  guestName: z.string().trim().min(1).max(120),
  guestEmail: z
    .string()
    .trim()
    .max(254)
    .refine(
      (value) => value === "" || z.string().email().safeParse(value).success,
      "Informe um e-mail válido",
    )
    .optional()
    .default(""),
  guestCompany: z.string().trim().max(200).optional().default(""),
  guestPhone: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  startsAt: IsoDate,
  durationMinutes: z.number().int().min(10).max(240).default(30),
  timezone: TimezoneSchema.default("America/Sao_Paulo"),
  meetingUrl: SafeMeetingUrlSchema.nullable().optional(),
  generateMeetingLink: z.boolean().optional().default(false),
  calendarProvider: ExternalCalendarProviderSchema.optional(),
});
export type CreateInternalBookingInput = z.infer<typeof CreateInternalBookingInput>;

export const ConnectedCalendarSummarySchema = z.object({
  connectionId: Id,
  provider: ExternalCalendarProviderSchema,
  displayName: z.string(),
});
export type ConnectedCalendarSummary = z.infer<typeof ConnectedCalendarSummarySchema>;

export const ExternalCalendarEventSchema = z.object({
  id: z.string(),
  provider: ExternalCalendarProviderSchema,
  title: z.string(),
  startsAt: IsoDate,
  endsAt: IsoDate,
  allDay: z.boolean(),
  meetingUrl: z.string().nullable(),
  htmlLink: z.string().nullable(),
  location: z.string().nullable(),
  attendees: z.array(z.string()),
});
export type ExternalCalendarEvent = z.infer<typeof ExternalCalendarEventSchema>;

export const ListExternalCalendarEventsInput = z.object({
  from: IsoDate,
  to: IsoDate,
  timezone: TimezoneSchema.optional(),
  forceRefresh: z.boolean().optional(),
});
export type ListExternalCalendarEventsInput = z.infer<typeof ListExternalCalendarEventsInput>;

export const ListExternalCalendarEventsOutput = z.object({
  connectedCalendars: z.array(ConnectedCalendarSummarySchema),
  composioAvailable: z.boolean(),
  events: z.array(ExternalCalendarEventSchema),
  syncedAt: IsoDate.nullable(),
  warning: z.string().nullable(),
});
export type ListExternalCalendarEventsOutput = z.infer<typeof ListExternalCalendarEventsOutput>;

export const ListBookingsInput = z.object({
  calendarId: Id.optional(),
  accountId: Id.optional(),
  hostUserId: Id.optional(),
  status: BookingStatusSchema.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export type ListBookingsInput = z.infer<typeof ListBookingsInput>;

export const UpdateBookingStatusInput = z.object({
  id: Id,
  status: z.enum(["done", "no_show", "cancelled"]),
  reason: z.string().trim().max(300).optional(),
});
export type UpdateBookingStatusInput = z.infer<typeof UpdateBookingStatusInput>;

export const BookingSlotSchema = z.object({
  startsAt: IsoDate,
  endsAt: IsoDate,
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  localTime: ClockSchema,
});
export type BookingSlot = z.infer<typeof BookingSlotSchema>;

export const PublicBookingCalendarSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  spaceName: z.string(),
  durationMinutes: z.number().int().positive(),
  timezone: z.string(),
  maxAdvanceDays: z.number().int().positive(),
  hasMeetingUrl: z.boolean(),
});
export type PublicBookingCalendar = z.infer<typeof PublicBookingCalendarSchema>;

export const PublicSlotsResponseSchema = z.object({
  calendar: PublicBookingCalendarSchema,
  slots: z.array(BookingSlotSchema),
});
export type PublicSlotsResponse = z.infer<typeof PublicSlotsResponseSchema>;

export const CreatePublicBookingInput = z.object({
  startsAt: IsoDate,
  guestName: z.string().trim().min(2).max(120),
  guestEmail: z.string().trim().email().max(254),
  guestCompany: z.string().trim().max(200).optional().default(""),
  guestPhone: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type CreatePublicBookingInput = z.infer<typeof CreatePublicBookingInput>;

export const ReschedulePublicBookingInput = z.object({
  startsAt: IsoDate,
});
export type ReschedulePublicBookingInput = z.infer<typeof ReschedulePublicBookingInput>;

export const CancelPublicBookingInput = z.object({
  reason: z.string().trim().max(300).optional(),
});
export type CancelPublicBookingInput = z.infer<typeof CancelPublicBookingInput>;

export const PublicBookingDetailSchema = z.object({
  id: Id,
  status: BookingStatusSchema,
  startsAt: IsoDate,
  endsAt: IsoDate,
  timezone: z.string(),
  calendarSlug: z.string(),
  calendarName: z.string(),
  spaceName: z.string(),
  hostName: z.string(),
  meetingUrl: z.string().nullable(),
  guestName: z.string(),
  guestEmail: z.string(),
  guestCompany: z.string(),
  guestPhone: z.string().nullable(),
  notes: z.string().nullable(),
  cancelReason: z.string().nullable(),
  manageToken: z.string().optional(),
  managePath: z.string().optional(),
});
export type PublicBookingDetail = z.infer<typeof PublicBookingDetailSchema>;

export function bookingPublicPath(slug: string): string {
  return `${BOOKING_PUBLIC_PATH_PREFIX}/${encodeURIComponent(slug)}`;
}

export function bookingManagePath(slug: string, manageToken: string): string {
  return `${bookingPublicPath(slug)}?token=${encodeURIComponent(manageToken)}`;
}

/** Builds a stable, URL-safe 16..40 char slug from a calendar name + random suffix. */
export function generateBookingSlug(name: string, randomSuffix: string): string {
  const prefix = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 22);
  const cleanSuffix = randomSuffix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16);
  const base = prefix ? `${prefix}-${cleanSuffix}` : `agenda-${cleanSuffix}`;
  return base.length >= 16 ? base.slice(0, 64) : `${base}${"0".repeat(16 - base.length)}`;
}

/** Personal/free email providers that cannot identify a B2B company on their own. */
const FREE_WEBMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.br",
  "outlook.com",
  "outlook.com.br",
  "live.com",
  "live.com.br",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "icloud.com",
  "me.com",
  "mac.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "ig.com.br",
  "globo.com",
  "globomail.com",
  "r7.com",
  "zipmail.com.br",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "aol.com",
  "zoho.com",
  "fastmail.com",
]);

export function isFreeWebmailDomain(domain: string | null | undefined): boolean {
  if (!domain) return true;
  const clean = normalizeDomain(domain);
  return !clean || FREE_WEBMAIL_DOMAINS.has(clean);
}

/**
 * Ensures every booked meeting links to a B2B company (`TargetAccount`).
 * If the guest omitted the company name, derives it from a corporate email domain;
 * rejects personal webmail without an explicit company name.
 */
export function resolveCompanyFromBookingInput(input: {
  guestCompany?: string | null;
  guestEmail: string;
}):
  | { ok: true; companyName: string; corporateDomain: string | null }
  | { ok: false; error: string } {
  const emailAt = input.guestEmail.lastIndexOf("@");
  const rawDomain = emailAt >= 0 ? input.guestEmail.slice(emailAt + 1) : "";
  const normalized = rawDomain ? normalizeDomain(rawDomain) : null;
  const corporateDomain = normalized && !isFreeWebmailDomain(normalized) ? normalized : null;

  const trimmedCompany = (input.guestCompany ?? "").trim();
  if (trimmedCompany.length >= 2) {
    return { ok: true, companyName: trimmedCompany.slice(0, 200), corporateDomain };
  }

  if (corporateDomain) {
    const label = corporateDomain.split(".")[0] ?? corporateDomain;
    const derived = label
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part[0]!.toUpperCase() + part.slice(1))
      .join(" ");
    if (derived.length >= 2) {
      return { ok: true, companyName: derived.slice(0, 200), corporateDomain };
    }
  }

  return {
    ok: false,
    error: "Informe o nome da empresa ou use um e-mail corporativo.",
  };
}

/** Adds `deltaDays` to a `YYYY-MM-DD` calendar date string without local-timezone drift. */
export function addCalendarDays(day: string, deltaDays: number): string {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function dayMinutesDiff(
  desiredDay: string,
  desiredMinutes: number,
  actualDay: string,
  actualMinutes: number,
): number {
  const [dy = 1970, dm = 1, dd = 1] = desiredDay.split("-").map(Number);
  const [ay = 1970, am = 1, ad = 1] = actualDay.split("-").map(Number);
  const dayDelta = Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
  return dayDelta * 1440 + (desiredMinutes - actualMinutes);
}

/**
 * Converts a wall-clock `(YYYY-MM-DD, HH:MM)` in an IANA timezone to a UTC `Date`,
 * independent of the host server's timezone. Returns `null` if the local time falls
 * inside a non-existent DST spring-forward gap.
 */
export function zonedLocalToUtc(day: string, time: string, timezone: string): Date | null {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  if (!y || !m || !d || hh === undefined || mm === undefined) return null;
  const desiredMinutes = hh * 60 + mm;

  let guessMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    const actual = localClock(new Date(guessMs), timezone);
    const diff = dayMinutesDiff(day, desiredMinutes, actual.day, parseClockMinutes(actual.time));
    if (diff === 0) break;
    guessMs += diff * 60_000;
  }

  const verified = localClock(new Date(guessMs), timezone);
  if (verified.day !== day || verified.time !== time) {
    return null;
  }
  return new Date(guessMs);
}

export interface ScheduledBookingWindow {
  id?: string;
  hostUserId: string;
  startsAt: Date;
  endsAt: Date;
}

/** True when `[startsAt, endsAt]` overlaps an existing scheduled booking for the same host (including buffer). */
export function hasHostConflict(input: {
  existingBookings: readonly ScheduledBookingWindow[];
  hostUserId: string;
  startsAt: Date;
  endsAt: Date;
  bufferMinutes: number;
  excludeBookingId?: string | undefined;
}): boolean {
  const bufferMs = Math.max(0, input.bufferMinutes) * 60_000;
  const candStart = input.startsAt.getTime();
  const candEnd = input.endsAt.getTime();
  for (const booking of input.existingBookings) {
    if (input.excludeBookingId && booking.id === input.excludeBookingId) continue;
    if (booking.hostUserId !== input.hostUserId) continue;
    const existStart = booking.startsAt.getTime();
    const existEnd = booking.endsAt.getTime();
    if (existStart < candEnd + bufferMs && existEnd + bufferMs > candStart) {
      return true;
    }
  }
  return false;
}

/**
 * Fair, deterministic round-robin host picker.
 * Starts at `roundRobinCursor % hostUserIds.length`, picks the first host not in `busyHostIds`,
 * and advances the cursor to `(pickedIndex + 1) % hostUserIds.length`.
 */
export function pickRoundRobinHost(input: {
  hostUserIds: readonly string[];
  roundRobinCursor: number;
  busyHostIds: ReadonlySet<string>;
}): { hostUserId: string; pickedIndex: number; nextCursor: number } | null {
  const count = input.hostUserIds.length;
  if (count === 0) return null;
  const start = ((input.roundRobinCursor % count) + count) % count;
  for (let offset = 0; offset < count; offset += 1) {
    const idx = (start + offset) % count;
    const hostUserId = input.hostUserIds[idx]!;
    if (!input.busyHostIds.has(hostUserId)) {
      return {
        hostUserId,
        pickedIndex: idx,
        nextCursor: (idx + 1) % count,
      };
    }
  }
  return null;
}

export interface SlotCalendarConfig {
  timezone: string;
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  availableDays: readonly number[];
  windowStart: string;
  windowEnd: string;
  skipBrazilHolidays: boolean;
  hostUserIds: readonly string[];
}

function formatClock(totalMinutes: number): string {
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const mm = String(totalMinutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Computes all bookable slots for a calendar across `[fromDate, fromDate + days - 1]`
 * strictly in `calendar.timezone`, respecting minimum notice, advance window, Brazil national
 * holidays, host buffers, and multi-host availability.
 */
export function computeAvailableSlots(input: {
  calendar: SlotCalendarConfig;
  existingBookings: readonly ScheduledBookingWindow[];
  fromDate?: string | undefined;
  days?: number | undefined;
  now?: Date | undefined;
  excludeBookingId?: string | undefined;
}): BookingSlot[] {
  const { calendar } = input;
  if (calendar.hostUserIds.length === 0) return [];
  const now = input.now ?? new Date();
  const todayLocal = localClock(now, calendar.timezone).day;
  const maxDayLocal = addCalendarDays(todayLocal, calendar.maxAdvanceDays);
  const startDay =
    input.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(input.fromDate) && input.fromDate > todayLocal
      ? input.fromDate
      : todayLocal;
  const spanDays = Math.min(Math.max(1, input.days ?? 14), 31);

  const earliestMs = now.getTime() + calendar.minNoticeMinutes * 60_000;
  const windowStartMin = parseClockMinutes(calendar.windowStart);
  const windowEndMin = parseClockMinutes(calendar.windowEnd);
  const durationMin = calendar.durationMinutes;
  const durationMs = durationMin * 60_000;
  if (durationMin <= 0 || windowStartMin + durationMin > windowEndMin) return [];

  const slots: BookingSlot[] = [];

  for (let offset = 0; offset < spanDays; offset += 1) {
    const day = addCalendarDays(startDay, offset);
    if (day > maxDayLocal) break;

    if (calendar.skipBrazilHolidays && brazilHolidayOn(day)?.kind === "holiday") {
      continue;
    }

    const midday = zonedLocalToUtc(day, "12:00", calendar.timezone);
    if (!midday) continue;
    const weekday = localClock(midday, calendar.timezone).weekday;
    if (!calendar.availableDays.includes(weekday)) continue;

    for (let min = windowStartMin; min + durationMin <= windowEndMin; min += durationMin) {
      const localTime = formatClock(min);
      const slotStart = zonedLocalToUtc(day, localTime, calendar.timezone);
      if (!slotStart) continue;
      if (slotStart.getTime() < earliestMs) continue;
      const slotEnd = new Date(slotStart.getTime() + durationMs);

      const hasFreeHost = calendar.hostUserIds.some(
        (hostUserId) =>
          !hasHostConflict({
            existingBookings: input.existingBookings,
            hostUserId,
            startsAt: slotStart,
            endsAt: slotEnd,
            bufferMinutes: calendar.bufferMinutes,
            excludeBookingId: input.excludeBookingId,
          }),
      );
      if (!hasFreeHost) continue;

      slots.push({
        startsAt: slotStart.toISOString(),
        endsAt: slotEnd.toISOString(),
        localDate: day,
        localTime,
      });
    }
  }

  return slots;
}

/** Validates whether an exact `startsAt` instant matches a legal slot on the calendar grid. */
export function isLegalCalendarSlot(input: {
  calendar: SlotCalendarConfig;
  startsAt: Date;
  now?: Date | undefined;
}): boolean {
  const { calendar, startsAt } = input;
  const now = input.now ?? new Date();
  if (!Number.isFinite(startsAt.getTime())) return false;
  const earliestMs = now.getTime() + calendar.minNoticeMinutes * 60_000;
  if (startsAt.getTime() < earliestMs) return false;

  const local = localClock(startsAt, calendar.timezone);
  const todayLocal = localClock(now, calendar.timezone).day;
  const maxDayLocal = addCalendarDays(todayLocal, calendar.maxAdvanceDays);
  if (local.day < todayLocal || local.day > maxDayLocal) return false;
  if (!calendar.availableDays.includes(local.weekday)) return false;
  if (calendar.skipBrazilHolidays && brazilHolidayOn(local.day)?.kind === "holiday") return false;

  const startMin = parseClockMinutes(local.time);
  const windowStartMin = parseClockMinutes(calendar.windowStart);
  const windowEndMin = parseClockMinutes(calendar.windowEnd);
  if (startMin < windowStartMin || startMin + calendar.durationMinutes > windowEndMin) {
    return false;
  }
  if ((startMin - windowStartMin) % calendar.durationMinutes !== 0) {
    return false;
  }
  // Reject non-zero seconds/milliseconds so slot boundaries stay exact.
  const canonical = zonedLocalToUtc(local.day, local.time, calendar.timezone);
  return Boolean(canonical && canonical.getTime() === startsAt.getTime());
}

/** Formats an ISO instant cleanly in a target timezone for emails, timeline notes, and host notices. */
export function formatBookingDateTime(
  iso: string | Date,
  timezone: string,
  locale = "pt-BR",
): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (!Number.isFinite(date.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
