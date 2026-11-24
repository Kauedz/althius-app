import type { ConnectorProvider, NotificationProvider } from "@althius/adapter-kit";
import type { SequenceSender } from "@althius/adapters";
import {
  createExternalCalendarEvent,
  deleteExternalCalendarEvent,
  notifyHostOfBookingEvent,
  sendBookingTransactionalNotification,
  updateExternalCalendarEvent,
} from "@althius/adapters";
import {
  AGENDA_FEATURE_ENABLED,
  BOOKING_API_PATH_PREFIX,
  BOOKING_SLUG_PATTERN,
  BOOKING_TOKEN_PATTERN,
  CancelPublicBookingInput,
  CreatePublicBookingInput,
  computeAvailableSlots,
  ReschedulePublicBookingInput,
} from "@althius/contracts";
import type { AccountEvents, PrismaClient, ThreadEvents } from "@althius/db";
import {
  attachExternalCalendarEventToBooking,
  cancelBookingByToken,
  createPublicBookingAtomic,
  getActiveBookingCalendarBySlug,
  getBookingByManageToken,
  listScheduledBookingsForHosts,
  rescheduleBookingByToken,
  runAsSystem,
  toPublicBookingDetail,
} from "@althius/db";
import type { Context, Hono } from "hono";
import { requestClientIp } from "./client-ip.js";

const RATE_WINDOW_MS = 60_000;
const READ_RATE_MAX = 60;
const WRITE_RATE_MAX = 15;
const MAX_DAYS_WINDOW = 31;

interface RateEntry {
  windowStart: number;
  count: number;
}

const PUBLIC_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function clientIpKey(c: Context): string {
  const resolved = requestClientIp(c);
  if (resolved) return resolved;
  const forwarded = c.req.raw.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = c.req.raw.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "local";
}

function publicJson(c: Context, body: unknown, status = 200) {
  return c.json(body, status as never, PUBLIC_SECURITY_HEADERS);
}

export interface PublicBookingRouteDeps {
  prisma: PrismaClient;
  events?: ThreadEvents | undefined;
  accountEvents?: AccountEvents | undefined;
  notifications?: NotificationProvider | undefined;
  outboundSender?: SequenceSender | undefined;
  composio?: (() => Promise<Pick<ConnectorProvider, "execute"> | undefined>) | undefined;
  webOrigin?: string | undefined;
  now?: (() => Date) | undefined;
  /** Override for tests; defaults to `AGENDA_FEATURE_ENABLED` (`true` in production). */
  enabled?: boolean | undefined;
}

/**
 * Mounts public, unauthenticated booking endpoints under `/api/b/:slug` with the same slug
 * validation and per-IP rate limiting discipline as `/api/p/:slug`.
 * Never returns internal space IDs, account lists, or other visitors' data.
 */
export function mountPublicBookingRoutes(app: Hono, deps: PublicBookingRouteDeps): void {
  if (!(deps.enabled ?? AGENDA_FEATURE_ENABLED)) {
    app.all(`${BOOKING_API_PATH_PREFIX}/*`, (c) => publicJson(c, { error: "not_found" }, 404));
    return;
  }

  const rateBuckets = new Map<string, RateEntry>();
  const nowDate = () => (deps.now ? deps.now() : new Date());

  const allowRate = (key: string, max: number): boolean => {
    const t = nowDate().getTime();
    const current = rateBuckets.get(key);
    if (!current || t - current.windowStart >= RATE_WINDOW_MS) {
      if (rateBuckets.size > 4_000) rateBuckets.clear();
      rateBuckets.set(key, { windowStart: t, count: 1 });
      return true;
    }
    if (current.count >= max) return false;
    current.count += 1;
    return true;
  };

  const validSlug = (c: Context): string | null => {
    const slug = c.req.param("slug") ?? "";
    return BOOKING_SLUG_PATTERN.test(slug) ? slug : null;
  };

  const validToken = (c: Context): string | null => {
    const token = c.req.param("token") ?? "";
    return BOOKING_TOKEN_PATTERN.test(token) ? token : null;
  };

  // GET /api/b/:slug?from=YYYY-MM-DD&days=14&excludeToken=...
  app.get(`${BOOKING_API_PATH_PREFIX}/:slug`, async (c) => {
    const slug = validSlug(c);
    if (!slug) return publicJson(c, { error: "not_found" }, 404);

    if (!allowRate(`read:${clientIpKey(c)}:${slug}`, READ_RATE_MAX)) {
      return publicJson(
        c,
        { error: "rate_limited", message: "Muitas tentativas. Aguarde um minuto." },
        429,
      );
    }

    const fromParam = c.req.query("from");
    const daysRaw = Number(c.req.query("days") ?? 14);
    const days = Number.isFinite(daysRaw)
      ? Math.min(Math.max(1, Math.trunc(daysRaw)), MAX_DAYS_WINDOW)
      : 14;
    const excludeToken = c.req.query("excludeToken");

    const now = nowDate();
    const payload = await runAsSystem("booking-public-slots-read", async () => {
      const calendar = await getActiveBookingCalendarBySlug(deps.prisma, slug);
      if (!calendar || calendar.hostUserIds.length === 0) return null;

      let excludeBookingId: string | undefined;
      if (excludeToken && BOOKING_TOKEN_PATTERN.test(excludeToken)) {
        const owned = await getBookingByManageToken(deps.prisma, slug, excludeToken);
        if (owned && owned.status === "scheduled") {
          excludeBookingId = owned.id;
        }
      }

      const rangeStart = new Date(now.getTime() - 24 * 60 * 60_000);
      const rangeEnd = new Date(now.getTime() + (calendar.maxAdvanceDays + 2) * 24 * 60 * 60_000);
      const existingBookings = await listScheduledBookingsForHosts(
        deps.prisma,
        calendar.spaceId,
        calendar.hostUserIds,
        rangeStart,
        rangeEnd,
      );

      const slots = computeAvailableSlots({
        calendar,
        existingBookings,
        fromDate: fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : undefined,
        days,
        now,
        excludeBookingId,
      });

      return {
        calendar: {
          slug: calendar.slug,
          name: calendar.name,
          description: calendar.description,
          spaceName: calendar.space.name,
          durationMinutes: calendar.durationMinutes,
          timezone: calendar.timezone,
          maxAdvanceDays: calendar.maxAdvanceDays,
          hasMeetingUrl: Boolean(calendar.meetingUrl),
        },
        slots,
      };
    });

    if (!payload) return publicJson(c, { error: "not_found" }, 404);
    return publicJson(c, payload, 200);
  });

  // POST /api/b/:slug/book
  app.post(`${BOOKING_API_PATH_PREFIX}/:slug/book`, async (c) => {
    const slug = validSlug(c);
    if (!slug) return publicJson(c, { error: "not_found" }, 404);

    if (!allowRate(`write:${clientIpKey(c)}:${slug}`, WRITE_RATE_MAX)) {
      return publicJson(
        c,
        { error: "rate_limited", message: "Muitas tentativas. Aguarde um minuto." },
        429,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return publicJson(c, { error: "invalid_json", message: "Dados inválidos." }, 400);
    }

    const parsed = CreatePublicBookingInput.safeParse(rawBody);
    if (!parsed.success) {
      return publicJson(
        c,
        {
          error: "validation_error",
          message: parsed.error.issues[0]?.message ?? "Verifique os campos informados.",
        },
        400,
      );
    }

    const now = nowDate();
    const outcome = await runAsSystem("booking-public-create", () =>
      createPublicBookingAtomic(deps.prisma, slug, parsed.data, now),
    );

    if (!outcome.ok) {
      const status =
        outcome.code === "not_found" ? 404 : outcome.code === "slot_unavailable" ? 409 : 400;
      return publicJson(c, { error: outcome.code, message: outcome.error }, status);
    }

    let finalBooking = outcome.booking;

    // External calendar sync (best-effort): creates event on host's connected Google Calendar / Outlook
    // and generates a Meet/Teams link when the booking calendar has no static link.
    if (deps.composio) {
      await runAsSystem("booking-public-calendar-sync", async () => {
        const calRes = await createExternalCalendarEvent(
          { prisma: deps.prisma, composio: deps.composio! },
          {
            spaceId: outcome.spaceId,
            userId: outcome.hostUserId,
            title: `${outcome.booking.calendarName} · ${outcome.booking.guestCompany}`,
            description: outcome.booking.notes ?? null,
            startsAt: new Date(outcome.booking.startsAt),
            endsAt: new Date(outcome.booking.endsAt),
            timezone: outcome.booking.timezone,
            attendees: [{ email: outcome.booking.guestEmail, name: outcome.booking.guestName }],
            location: outcome.booking.meetingUrl,
            generateMeetingLink: !outcome.booking.meetingUrl,
          },
        );
        if (calRes.ok) {
          const resolvedUrl = calRes.meetingUrl ?? outcome.booking.meetingUrl;
          await attachExternalCalendarEventToBooking(deps.prisma, {
            spaceId: outcome.spaceId,
            bookingId: outcome.booking.id,
            externalEventId: calRes.externalEventId,
            externalProvider: calRes.provider,
            meetingUrl: resolvedUrl,
          });
          if (resolvedUrl && resolvedUrl !== finalBooking.meetingUrl) {
            finalBooking = { ...finalBooking, meetingUrl: resolvedUrl };
          }
        }
      }).catch(() => undefined);
    }

    // Internal host notice + transactional confirmation email (best-effort, never fails the booking).
    await runAsSystem("booking-public-post-hooks", async () => {
      await notifyHostOfBookingEvent(
        { prisma: deps.prisma, events: deps.events, notifications: deps.notifications },
        {
          kind: "booked",
          bookingId: finalBooking.id,
          spaceId: outcome.spaceId,
          hostUserId: outcome.hostUserId,
          calendarName: finalBooking.calendarName,
          guestName: finalBooking.guestName,
          guestCompany: finalBooking.guestCompany,
          guestEmail: finalBooking.guestEmail,
          startsAt: finalBooking.startsAt,
          timezone: finalBooking.timezone,
          meetingUrl: finalBooking.meetingUrl,
          stagePreservedReason: outcome.stagePreservedReason,
        },
      );

      const sent = await sendBookingTransactionalNotification(
        {
          prisma: deps.prisma,
          outboundSender: deps.outboundSender,
          webOrigin: deps.webOrigin,
        },
        {
          kind: "confirmation",
          spaceId: outcome.spaceId,
          hostUserId: outcome.hostUserId,
          hostName: finalBooking.hostName,
          spaceName: finalBooking.spaceName,
          calendarSlug: finalBooking.calendarSlug,
          calendarName: finalBooking.calendarName,
          accountId: outcome.accountId,
          contactId: outcome.contactId,
          guestName: finalBooking.guestName,
          guestEmail: finalBooking.guestEmail,
          guestPhone: finalBooking.guestPhone,
          startsAt: finalBooking.startsAt,
          timezone: finalBooking.timezone,
          meetingUrl: finalBooking.meetingUrl,
          manageToken: outcome.manageToken,
          sendEmail: outcome.sendEmailReminders,
          sendWhatsapp: outcome.sendWhatsappReminders,
          now,
        },
      );
      if (
        (sent.emailSent || sent.whatsappSent) &&
        typeof deps.prisma.meetingBooking?.updateMany === "function"
      ) {
        await deps.prisma.meetingBooking
          .updateMany({
            where: { id: finalBooking.id },
            data: { confirmationSentAt: now },
          })
          .catch(() => undefined);
      }
    }).catch(() => undefined);

    await deps.accountEvents?.notify(outcome.spaceId).catch(() => undefined);
    return publicJson(c, { booking: finalBooking }, 201);
  });

  // GET /api/b/:slug/manage/:token
  app.get(`${BOOKING_API_PATH_PREFIX}/:slug/manage/:token`, async (c) => {
    const slug = validSlug(c);
    const token = validToken(c);
    if (!slug || !token) return publicJson(c, { error: "not_found" }, 404);

    if (!allowRate(`read:${clientIpKey(c)}:${slug}`, READ_RATE_MAX)) {
      return publicJson(
        c,
        { error: "rate_limited", message: "Muitas tentativas. Aguarde um minuto." },
        429,
      );
    }

    const row = await runAsSystem("booking-public-manage-read", () =>
      getBookingByManageToken(deps.prisma, slug, token),
    );
    if (!row) return publicJson(c, { error: "not_found" }, 404);

    return publicJson(
      c,
      {
        booking: toPublicBookingDetail(row as never, true),
        canReschedule: row.status === "scheduled" && row.calendar.active,
        canCancel: row.status === "scheduled",
      },
      200,
    );
  });

  // POST /api/b/:slug/manage/:token/cancel
  app.post(`${BOOKING_API_PATH_PREFIX}/:slug/manage/:token/cancel`, async (c) => {
    const slug = validSlug(c);
    const token = validToken(c);
    if (!slug || !token) return publicJson(c, { error: "not_found" }, 404);

    if (!allowRate(`write:${clientIpKey(c)}:${slug}`, WRITE_RATE_MAX)) {
      return publicJson(
        c,
        { error: "rate_limited", message: "Muitas tentativas. Aguarde um minuto." },
        429,
      );
    }

    let rawBody: unknown = {};
    try {
      const text = await c.req.text();
      rawBody = text ? JSON.parse(text) : {};
    } catch {
      return publicJson(c, { error: "invalid_json", message: "Dados inválidos." }, 400);
    }
    const parsed = CancelPublicBookingInput.safeParse(rawBody);
    if (!parsed.success) {
      return publicJson(c, { error: "validation_error", message: "Motivo inválido." }, 400);
    }

    const now = nowDate();
    const outcome = await runAsSystem("booking-public-cancel", () =>
      cancelBookingByToken(deps.prisma, slug, token, parsed.data.reason, now),
    );
    if (!outcome.ok) {
      return publicJson(
        c,
        { error: outcome.code, message: outcome.error },
        outcome.code === "not_found" ? 404 : 409,
      );
    }

    if (!outcome.alreadyCancelled) {
      await runAsSystem("booking-public-cancel-hooks", async () => {
        if (deps.composio && outcome.externalEventId && outcome.externalProvider) {
          await deleteExternalCalendarEvent(
            { prisma: deps.prisma, composio: deps.composio },
            {
              spaceId: outcome.spaceId,
              userId: outcome.hostUserId,
              provider: outcome.externalProvider,
              externalEventId: outcome.externalEventId,
            },
          ).catch(() => undefined);
        }
        await notifyHostOfBookingEvent(
          { prisma: deps.prisma, events: deps.events, notifications: deps.notifications },
          {
            kind: "cancelled",
            bookingId: outcome.booking.id,
            spaceId: outcome.spaceId,
            hostUserId: outcome.hostUserId,
            calendarName: outcome.booking.calendarName,
            guestName: outcome.booking.guestName,
            guestCompany: outcome.booking.guestCompany,
            guestEmail: outcome.booking.guestEmail,
            startsAt: outcome.booking.startsAt,
            timezone: outcome.booking.timezone,
            cancelReason: outcome.booking.cancelReason,
          },
        );
        await sendBookingTransactionalNotification(
          {
            prisma: deps.prisma,
            outboundSender: deps.outboundSender,
            webOrigin: deps.webOrigin,
          },
          {
            kind: "cancelled",
            spaceId: outcome.spaceId,
            hostUserId: outcome.hostUserId,
            hostName: outcome.booking.hostName,
            spaceName: outcome.booking.spaceName,
            calendarSlug: outcome.booking.calendarSlug,
            calendarName: outcome.booking.calendarName,
            accountId: outcome.accountId,
            guestName: outcome.booking.guestName,
            guestEmail: outcome.booking.guestEmail,
            startsAt: outcome.booking.startsAt,
            timezone: outcome.booking.timezone,
            cancelReason: outcome.booking.cancelReason,
            sendEmail: outcome.sendEmailReminders,
            now,
          },
        );
      }).catch(() => undefined);
      await deps.accountEvents?.notify(outcome.spaceId).catch(() => undefined);
    }

    return publicJson(c, { booking: outcome.booking }, 200);
  });

  // POST /api/b/:slug/manage/:token/reschedule
  app.post(`${BOOKING_API_PATH_PREFIX}/:slug/manage/:token/reschedule`, async (c) => {
    const slug = validSlug(c);
    const token = validToken(c);
    if (!slug || !token) return publicJson(c, { error: "not_found" }, 404);

    if (!allowRate(`write:${clientIpKey(c)}:${slug}`, WRITE_RATE_MAX)) {
      return publicJson(
        c,
        { error: "rate_limited", message: "Muitas tentativas. Aguarde um minuto." },
        429,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return publicJson(c, { error: "invalid_json", message: "Dados inválidos." }, 400);
    }
    const parsed = ReschedulePublicBookingInput.safeParse(rawBody);
    if (!parsed.success) {
      return publicJson(
        c,
        { error: "validation_error", message: "Informe um novo horário válido." },
        400,
      );
    }

    const now = nowDate();
    const outcome = await runAsSystem("booking-public-reschedule", () =>
      rescheduleBookingByToken(deps.prisma, slug, token, parsed.data.startsAt, now),
    );
    if (!outcome.ok) {
      const status =
        outcome.code === "not_found"
          ? 404
          : outcome.code === "slot_unavailable" || outcome.code === "cannot_reschedule"
            ? 409
            : 400;
      return publicJson(c, { error: outcome.code, message: outcome.error }, status);
    }

    await runAsSystem("booking-public-reschedule-hooks", async () => {
      if (deps.composio && outcome.externalEventId && outcome.externalProvider) {
        await updateExternalCalendarEvent(
          { prisma: deps.prisma, composio: deps.composio },
          {
            spaceId: outcome.spaceId,
            userId: outcome.hostUserId,
            provider: outcome.externalProvider,
            externalEventId: outcome.externalEventId,
            startsAt: new Date(outcome.booking.startsAt),
            endsAt: new Date(outcome.booking.endsAt),
            timezone: outcome.booking.timezone,
          },
        ).catch(() => undefined);
      }
      await notifyHostOfBookingEvent(
        { prisma: deps.prisma, events: deps.events, notifications: deps.notifications },
        {
          kind: "rescheduled",
          bookingId: outcome.booking.id,
          spaceId: outcome.spaceId,
          hostUserId: outcome.hostUserId,
          calendarName: outcome.booking.calendarName,
          guestName: outcome.booking.guestName,
          guestCompany: outcome.booking.guestCompany,
          guestEmail: outcome.booking.guestEmail,
          startsAt: outcome.booking.startsAt,
          timezone: outcome.booking.timezone,
          nonceSuffix: outcome.booking.startsAt,
        },
      );
      await sendBookingTransactionalNotification(
        {
          prisma: deps.prisma,
          outboundSender: deps.outboundSender,
          webOrigin: deps.webOrigin,
        },
        {
          kind: "rescheduled",
          spaceId: outcome.spaceId,
          hostUserId: outcome.hostUserId,
          hostName: outcome.booking.hostName,
          spaceName: outcome.booking.spaceName,
          calendarSlug: outcome.booking.calendarSlug,
          calendarName: outcome.booking.calendarName,
          accountId: outcome.accountId,
          guestName: outcome.booking.guestName,
          guestEmail: outcome.booking.guestEmail,
          guestPhone: outcome.booking.guestPhone,
          startsAt: outcome.booking.startsAt,
          timezone: outcome.booking.timezone,
          meetingUrl: outcome.booking.meetingUrl,
          manageToken: outcome.manageToken,
          sendEmail: outcome.sendEmailReminders,
          sendWhatsapp: outcome.sendWhatsappReminders,
          now,
        },
      );
    }).catch(() => undefined);

    await deps.accountEvents?.notify(outcome.spaceId).catch(() => undefined);
    return publicJson(c, { booking: outcome.booking }, 200);
  });
}
