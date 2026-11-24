import type { NotificationProvider } from "@althius/adapter-kit";
import {
  AGENDA_FEATURE_ENABLED,
  BOOKING_REMINDER_1H_HOURS,
  BOOKING_REMINDER_24H_HOURS,
  NO_SHOW_GRACE_MINUTES,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { emitFunnelEvent } from "@althius/db";
import {
  ensureNoShowRescheduleDraft,
  notifyHostOfBookingEvent,
  sendBookingTransactionalNotification,
} from "./booking-notifications.js";
import type { SequenceSender } from "./sequence-dispatch.js";

const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;
const BATCH_SIZE = 50;

export interface BookingReconcilerDeps {
  prisma: PrismaClient;
  outboundSender?: SequenceSender | undefined;
  events?: { notify(threadId: string, seq: number): Promise<unknown> } | undefined;
  notifications?: NotificationProvider | undefined;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  webOrigin?: string | undefined;
  /** Override for tests; defaults to `AGENDA_FEATURE_ENABLED` (`false` in production). */
  enabled?: boolean | undefined;
}

export { AGENDA_FEATURE_ENABLED };

export interface BookingReconcileResult {
  reminders24hSent: number;
  reminders1hSent: number;
  noShowsMarked: number;
  noShowDraftsCreated: number;
}

/**
 * Periodic worker pass for meeting bookings:
 * 1. Sends transactional 24h and 1h reminders (only when the workspace has a connected email sender,
 *    or connected WhatsApp sender when opted in + phone provided + within sequence hours).
 * 2. Detects overdue `scheduled` meetings past `endsAt + NO_SHOW_GRACE_MINUTES`, marks them `no_show`,
 *    emits canonical `meeting_no_show`, and lands a reschedule follow-up draft in Approvals (never auto-sent).
 */
export async function reconcileMeetingBookings(
  deps: BookingReconcilerDeps,
  now: Date = new Date(),
): Promise<BookingReconcileResult> {
  if (!(deps.enabled ?? AGENDA_FEATURE_ENABLED)) {
    return {
      reminders24hSent: 0,
      reminders1hSent: 0,
      noShowsMarked: 0,
      noShowDraftsCreated: 0,
    };
  }

  let reminders24hSent = 0;
  let reminders1hSent = 0;
  let noShowsMarked = 0;
  let noShowDraftsCreated = 0;

  const changedSpaces = new Set<string>();

  // 1. 24h reminders: startsAt in (now + 2h, now + 24h], booked >= 24h before startsAt
  const due24h = await deps.prisma.meetingBooking.findMany({
    where: {
      status: "scheduled",
      reminder24hSentAt: null,
      startsAt: {
        gt: new Date(now.getTime() + 2 * HOUR_MS),
        lte: new Date(now.getTime() + BOOKING_REMINDER_24H_HOURS * HOUR_MS),
      },
    },
    include: {
      calendar: true,
      space: { select: { name: true } },
      hostUser: { select: { name: true } },
    },
    orderBy: { startsAt: "asc" },
    take: BATCH_SIZE,
  });

  for (const booking of due24h) {
    const claimed = await deps.prisma.meetingBooking.updateMany({
      where: { id: booking.id, status: "scheduled", reminder24hSentAt: null },
      data: { reminder24hSentAt: now },
    });
    if (claimed.count !== 1) continue;

    // Skip 24h reminder if the prospect just booked less than 24h before the meeting (they just got confirmation).
    if (booking.startsAt.getTime() - booking.createdAt.getTime() < 24 * HOUR_MS) {
      continue;
    }

    const sent = await sendBookingTransactionalNotification(deps, {
      kind: "reminder_24h",
      spaceId: booking.spaceId,
      hostUserId: booking.hostUserId,
      hostName: booking.hostUser.name,
      spaceName: booking.space.name,
      calendarSlug: booking.calendar.slug,
      calendarName: booking.title ?? booking.calendar.name,
      accountId: booking.accountId,
      contactId: booking.contactId,
      guestName: booking.guestName,
      guestEmail: booking.guestEmail,
      guestPhone: booking.guestPhone,
      startsAt: booking.startsAt,
      timezone: booking.timezone,
      meetingUrl: booking.meetingUrl,
      manageToken: booking.manageToken,
      sendEmail: booking.calendar.sendEmailReminders,
      sendWhatsapp: booking.calendar.sendWhatsappReminders,
      now,
    });
    if (sent.emailSent || sent.whatsappSent) reminders24hSent += 1;
  }

  // 2. 1h reminders: startsAt in (now, now + 1h], booked >= 90m before startsAt
  const due1h = await deps.prisma.meetingBooking.findMany({
    where: {
      status: "scheduled",
      reminder1hSentAt: null,
      startsAt: {
        gt: now,
        lte: new Date(now.getTime() + BOOKING_REMINDER_1H_HOURS * HOUR_MS),
      },
    },
    include: {
      calendar: true,
      space: { select: { name: true } },
      hostUser: { select: { name: true } },
    },
    orderBy: { startsAt: "asc" },
    take: BATCH_SIZE,
  });

  for (const booking of due1h) {
    const claimed = await deps.prisma.meetingBooking.updateMany({
      where: { id: booking.id, status: "scheduled", reminder1hSentAt: null },
      data: { reminder1hSentAt: now },
    });
    if (claimed.count !== 1) continue;

    if (booking.startsAt.getTime() - booking.createdAt.getTime() < 90 * MINUTE_MS) {
      continue;
    }

    const sent = await sendBookingTransactionalNotification(deps, {
      kind: "reminder_1h",
      spaceId: booking.spaceId,
      hostUserId: booking.hostUserId,
      hostName: booking.hostUser.name,
      spaceName: booking.space.name,
      calendarSlug: booking.calendar.slug,
      calendarName: booking.title ?? booking.calendar.name,
      accountId: booking.accountId,
      contactId: booking.contactId,
      guestName: booking.guestName,
      guestEmail: booking.guestEmail,
      guestPhone: booking.guestPhone,
      startsAt: booking.startsAt,
      timezone: booking.timezone,
      meetingUrl: booking.meetingUrl,
      manageToken: booking.manageToken,
      sendEmail: booking.calendar.sendEmailReminders,
      sendWhatsapp: booking.calendar.sendWhatsappReminders,
      now,
    });
    if (sent.emailSent || sent.whatsappSent) reminders1hSent += 1;
  }

  // 3. Automatic no-show detection after endsAt + NO_SHOW_GRACE_MINUTES
  const noShowCutoff = new Date(now.getTime() - NO_SHOW_GRACE_MINUTES * MINUTE_MS);
  const overdue = await deps.prisma.meetingBooking.findMany({
    where: {
      status: "scheduled",
      endsAt: { lte: noShowCutoff },
    },
    include: {
      calendar: true,
      hostUser: { select: { name: true } },
    },
    orderBy: { endsAt: "asc" },
    take: BATCH_SIZE,
  });

  for (const booking of overdue) {
    const claimed = await deps.prisma.meetingBooking.updateMany({
      where: { id: booking.id, status: "scheduled" },
      data: { status: "no_show", noShowDetectedAt: now },
    });
    if (claimed.count !== 1) continue;
    noShowsMarked += 1;
    changedSpaces.add(booking.spaceId);

    if (booking.accountId) {
      await emitFunnelEvent(deps.prisma, {
        spaceId: booking.spaceId,
        accountId: booking.accountId,
        eventType: "meeting_no_show",
        factId: booking.id,
        payload: {
          bookingId: booking.id,
          contactId: booking.contactId,
          startsAt: booking.startsAt.toISOString(),
        },
        occurredAt: now.toISOString(),
      });
    }

    const draft = await ensureNoShowRescheduleDraft(deps, {
      bookingId: booking.id,
      spaceId: booking.spaceId,
      hostUserId: booking.hostUserId,
      accountId: booking.accountId,
      contactId: booking.contactId,
      guestName: booking.guestName,
      guestCompany: booking.guestCompany,
      calendarSlug: booking.calendar.slug,
      calendarName: booking.calendar.name,
    });
    if (draft.created) noShowDraftsCreated += 1;

    await notifyHostOfBookingEvent(deps, {
      kind: "no_show",
      bookingId: booking.id,
      spaceId: booking.spaceId,
      hostUserId: booking.hostUserId,
      calendarName: booking.calendar.name,
      guestName: booking.guestName,
      guestCompany: booking.guestCompany,
      guestEmail: booking.guestEmail,
      startsAt: booking.startsAt,
      timezone: booking.timezone,
      draftCreatedForApproval: draft.created || draft.delegatedToRoutine,
    });
  }

  for (const spaceId of changedSpaces) {
    await deps.onAccountChange?.(spaceId).catch(() => undefined);
  }

  return { reminders24hSent, reminders1hSent, noShowsMarked, noShowDraftsCreated };
}
