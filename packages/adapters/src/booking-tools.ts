import { CreateBookingCalendarInput, computeAvailableSlots } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  createBookingCalendar,
  listBookingCalendars,
  listScheduledBookingsForHosts,
} from "@althius/db";

export async function bookingCalendarListTool(
  deps: { prisma: PrismaClient },
  input: {
    spaceId: string;
    slug?: string | undefined;
    includeSlots?: boolean | undefined;
    days?: number | undefined;
  },
) {
  const calendars = await listBookingCalendars(deps.prisma, input.spaceId);
  const filtered = input.slug ? calendars.filter((c) => c.slug === input.slug) : calendars;
  if (!input.includeSlots) {
    return {
      calendars: filtered.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        publicPath: c.publicPath,
        active: c.active,
        durationMinutes: c.durationMinutes,
        bufferMinutes: c.bufferMinutes,
        timezone: c.timezone,
        hosts: c.hosts,
        meetingUrl: c.meetingUrl,
      })),
    };
  }

  const now = new Date();
  const days = Math.min(Math.max(1, input.days ?? 7), 14);
  const rangeEnd = new Date(now.getTime() + (days + 2) * 24 * 60 * 60_000);
  const withSlots = await Promise.all(
    filtered.map(async (c) => {
      const existing = c.active
        ? await listScheduledBookingsForHosts(
            deps.prisma,
            input.spaceId,
            c.hostUserIds,
            now,
            rangeEnd,
          )
        : [];
      const slots = c.active
        ? computeAvailableSlots({
            calendar: c,
            existingBookings: existing,
            days,
            now,
          }).slice(0, 20)
        : [];
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        publicPath: c.publicPath,
        active: c.active,
        durationMinutes: c.durationMinutes,
        timezone: c.timezone,
        hosts: c.hosts,
        nextSlots: slots,
      };
    }),
  );
  return { calendars: withSlots };
}

export async function bookingCalendarCreateTool(
  deps: {
    prisma: PrismaClient;
    onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  },
  input: {
    spaceId: string;
    userId: string;
    args: Record<string, unknown>;
  },
) {
  const parsed = CreateBookingCalendarInput.safeParse(input.args);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid calendar settings." };
  }
  const created = await createBookingCalendar(
    deps.prisma,
    input.spaceId,
    input.userId,
    parsed.data,
  );
  if (!created.ok) return { error: created.error };
  await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
  return {
    calendar: {
      id: created.value.id,
      name: created.value.name,
      slug: created.value.slug,
      publicPath: created.value.publicPath,
      durationMinutes: created.value.durationMinutes,
      timezone: created.value.timezone,
      hosts: created.value.hosts,
      active: created.value.active,
    },
  };
}
