import {
  createExternalCalendarEvent,
  deleteExternalCalendarEvent,
  ensureNoShowRescheduleDraft,
  listUserExternalCalendarEvents,
  notifyHostOfBookingEvent,
  sendBookingTransactionalNotification,
} from "@althius/adapters";
import {
  createBookingCalendar,
  createInternalMeetingBooking,
  deleteBookingCalendar,
  listBookingCalendars,
  listMeetingBookings,
  updateBookingCalendar,
  updateMeetingBookingStatus,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Authenticated workspace booking calendars, internal meetings, and Composio calendar sync routes. */
export function bookingsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });
  const resolveComposio = async () =>
    (await deps.integrationSettings?.resolve("composio").catch(() => undefined)) ?? undefined;

  return {
    bookings: {
      calendars: {
        list: authed.bookings.calendars.list.handler(({ context }) =>
          listBookingCalendars(deps.prisma, context.actor.spaceId),
        ),
        create: authed.bookings.calendars.create.handler(async ({ context, input }) => {
          const result = await createBookingCalendar(
            deps.prisma,
            context.actor.spaceId,
            context.actor.userId,
            input,
          );
          if (!result.ok) throw refuse(result.error);
          await deps.accountEvents.notify(context.actor.spaceId).catch(() => undefined);
          return result.value;
        }),
        update: authed.bookings.calendars.update.handler(async ({ context, input }) => {
          const result = await updateBookingCalendar(deps.prisma, context.actor.spaceId, input);
          if (!result.ok) throw refuse(result.error);
          await deps.accountEvents.notify(context.actor.spaceId).catch(() => undefined);
          return result.value;
        }),
        delete: authed.bookings.calendars.delete.handler(async ({ context, input }) => {
          const result = await deleteBookingCalendar(deps.prisma, context.actor.spaceId, input.id);
          if (result.deleted) {
            await deps.accountEvents.notify(context.actor.spaceId).catch(() => undefined);
          }
          return result;
        }),
      },
      list: authed.bookings.list.handler(({ context, input }) =>
        listMeetingBookings(deps.prisma, context.actor.spaceId, input ?? {}),
      ),
      create: authed.bookings.create.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const startsAt = new Date(input.startsAt);
        if (!Number.isFinite(startsAt.getTime())) {
          throw refuse("Informe data e horário válidos.");
        }
        const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);

        let external:
          | {
              meetingUrl?: string | null;
              externalEventId?: string | null;
              externalProvider?: "googlecalendar" | "outlook" | null;
            }
          | undefined;

        if (input.generateMeetingLink) {
          const calRes = await createExternalCalendarEvent(
            { prisma: deps.prisma, composio: resolveComposio },
            {
              spaceId,
              userId,
              preferredProvider: input.calendarProvider,
              title: input.title,
              description: input.notes ?? null,
              startsAt,
              endsAt,
              timezone: input.timezone,
              attendees: input.guestEmail
                ? [{ email: input.guestEmail, name: input.guestName }]
                : [],
              location: input.meetingUrl ?? null,
              generateMeetingLink: true,
            },
          );
          if (!calRes.ok) {
            if (calRes.reason === "no_connection") {
              throw refuse(
                "Conecte o Google Agenda ou Outlook antes de gerar um link de reunião automaticamente.",
              );
            }
            if (calRes.reason === "composio_unavailable") {
              throw refuse(
                "Integração de calendário indisponível no momento. Cole um link manualmente.",
              );
            }
            throw refuse(
              "Não foi possível criar o evento no calendário conectado. Tente novamente ou cole um link manualmente.",
            );
          }
          external = {
            meetingUrl: calRes.meetingUrl ?? input.meetingUrl ?? null,
            externalEventId: calRes.externalEventId,
            externalProvider: calRes.provider,
          };
        }

        const result = await createInternalMeetingBooking(
          deps.prisma,
          spaceId,
          userId,
          input,
          external,
        );
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(spaceId).catch(() => undefined);
        return result.booking;
      }),
      calendarEvents: authed.bookings.calendarEvents.handler(({ context, input }) =>
        listUserExternalCalendarEvents(
          { prisma: deps.prisma, composio: resolveComposio },
          {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            from: input.from,
            to: input.to,
            timezone: input.timezone,
            forceRefresh: input.forceRefresh,
          },
        ),
      ),
      updateStatus: authed.bookings.updateStatus.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const result = await updateMeetingBookingStatus(deps.prisma, spaceId, input);
        if (!result.ok) throw refuse(result.error);

        const {
          booking,
          previousStatus,
          calendarSlug,
          sendEmailReminders,
          externalEventId,
          externalProvider,
        } = result;
        if (previousStatus !== booking.status) {
          if (booking.status === "cancelled" && externalEventId && externalProvider) {
            await deleteExternalCalendarEvent(
              { prisma: deps.prisma, composio: resolveComposio },
              {
                spaceId,
                userId: booking.hostUserId,
                provider: externalProvider,
                externalEventId,
              },
            ).catch(() => undefined);
          }
          if (booking.status === "no_show") {
            const draft = await ensureNoShowRescheduleDraft(
              { prisma: deps.prisma, webOrigin: deps.env.webOrigin },
              {
                bookingId: booking.id,
                spaceId,
                hostUserId: booking.hostUserId,
                accountId: booking.accountId,
                contactId: booking.contactId,
                guestName: booking.guestName,
                guestCompany: booking.guestCompany,
                calendarSlug,
                calendarName: booking.calendarName,
              },
            );
            await notifyHostOfBookingEvent(
              { prisma: deps.prisma, events: deps.events, notifications: deps.notifications },
              {
                kind: "no_show",
                bookingId: booking.id,
                spaceId,
                hostUserId: booking.hostUserId,
                calendarName: booking.calendarName,
                guestName: booking.guestName,
                guestCompany: booking.guestCompany,
                guestEmail: booking.guestEmail,
                startsAt: booking.startsAt,
                timezone: booking.timezone,
                draftCreatedForApproval: draft.created || draft.delegatedToRoutine,
              },
            );
          } else if (booking.status === "cancelled" && sendEmailReminders && deps.outboundSender) {
            const space = await deps.prisma.space.findUnique({
              where: { id: spaceId },
              select: { name: true },
            });
            await sendBookingTransactionalNotification(
              {
                prisma: deps.prisma,
                outboundSender: deps.outboundSender,
                webOrigin: deps.env.webOrigin,
              },
              {
                kind: "cancelled",
                spaceId,
                hostUserId: booking.hostUserId,
                hostName: booking.hostName,
                spaceName: space?.name ?? "Althius",
                calendarSlug,
                calendarName: booking.calendarName,
                accountId: booking.accountId,
                contactId: booking.contactId,
                guestName: booking.guestName,
                guestEmail: booking.guestEmail,
                startsAt: booking.startsAt,
                timezone: booking.timezone,
                cancelReason: booking.cancelReason,
                sendEmail: true,
              },
            );
          }
        }

        await deps.accountEvents.notify(spaceId).catch(() => undefined);
        return booking;
      }),
    },
  };
}
