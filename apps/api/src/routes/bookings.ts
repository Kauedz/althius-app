import {
  ensureNoShowRescheduleDraft,
  notifyHostOfBookingEvent,
  sendBookingTransactionalNotification,
} from "@althius/adapters";
import {
  createBookingCalendar,
  deleteBookingCalendar,
  listBookingCalendars,
  listMeetingBookings,
  updateBookingCalendar,
  updateMeetingBookingStatus,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Authenticated workspace booking calendars and weekly meeting management routes. */
export function bookingsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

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
      updateStatus: authed.bookings.updateStatus.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const result = await updateMeetingBookingStatus(deps.prisma, spaceId, input);
        if (!result.ok) throw refuse(result.error);

        const { booking, previousStatus, calendarSlug, sendEmailReminders } = result;
        if (previousStatus !== booking.status) {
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
