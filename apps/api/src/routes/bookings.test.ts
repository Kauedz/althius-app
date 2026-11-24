import type { PrismaClient } from "@althius/db";
import { call } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const adaptersMock = vi.hoisted(() => ({
  createExternalCalendarEvent: vi.fn(),
  deleteExternalCalendarEvent: vi.fn(async () => ({ ok: true as const })),
  listUserExternalCalendarEvents: vi.fn(),
  ensureNoShowRescheduleDraft: vi.fn(async () => ({ created: false, delegatedToRoutine: false })),
  notifyHostOfBookingEvent: vi.fn(async () => undefined),
  sendBookingTransactionalNotification: vi.fn(async () => undefined),
}));

const dbMock = vi.hoisted(() => ({
  createBookingCalendar: vi.fn(),
  createInternalMeetingBooking: vi.fn(),
  deleteBookingCalendar: vi.fn(),
  listBookingCalendars: vi.fn(async () => []),
  listMeetingBookings: vi.fn(async () => []),
  updateBookingCalendar: vi.fn(),
  updateMeetingBookingStatus: vi.fn(),
}));

vi.mock("@althius/adapters", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/adapters")>()),
  ...adaptersMock,
}));

vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/db")>()),
  ...dbMock,
}));

import { createRouter, type RouterDeps } from "../router.js";

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "renan@example.com",
  isDeploymentOwner: false,
};

function makeBookingDto(overrides: Record<string, unknown> = {}) {
  return {
    id: "bk-1",
    spaceId: "space-1",
    calendarId: "cal-1",
    calendarName: "Agenda",
    calendarSlug: "agenda-abc",
    title: "Demo Revenue OS",
    hostUserId: "user-1",
    hostName: "Renan",
    accountId: "acc-1",
    accountName: "Acme Brasil",
    contactId: "ct-1",
    contactName: "Carlos",
    interactionId: "int-1",
    guestName: "Carlos",
    guestEmail: "carlos@acme.com.br",
    guestCompany: "Acme Brasil",
    guestPhone: null,
    notes: "Apresentação",
    startsAt: "2026-11-24T13:00:00.000Z",
    endsAt: "2026-11-24T13:30:00.000Z",
    timezone: "America/Sao_Paulo",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    externalEventId: "gcal-ev-1",
    externalProvider: "googlecalendar" as const,
    status: "scheduled" as const,
    cancelReason: null,
    confirmationSentAt: null,
    reminder24hSentAt: null,
    reminder1hSentAt: null,
    noShowDetectedAt: null,
    cancelledAt: null,
    completedAt: null,
    createdAt: "2026-11-23T12:00:00.000Z",
    ...overrides,
  };
}

function makeDeps() {
  const notify = vi.fn(async () => undefined);
  const prisma = {
    space: { findUnique: vi.fn(async () => ({ name: "Althius" })) },
  } as unknown as PrismaClient;

  const deps = {
    prisma,
    accountEvents: { notify },
    integrationSettings: {
      resolve: vi.fn(async () => ({ apiKey: "comp_test", apiUrl: "https://backend.composio.dev" })),
    },
    env: {
      agentRuntime: "mock",
      defaultProvider: "anthropic",
      defaultModel: "claude",
      webOrigin: "https://app.althius.test",
    },
  } as unknown as RouterDeps;

  return { deps, notify };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("bookings routes", () => {
  it("creates an internal meeting with a pasted link without calling external calendars", async () => {
    const { deps, notify } = makeDeps();
    const created = makeBookingDto({
      externalEventId: null,
      externalProvider: null,
      meetingUrl: "https://zoom.us/j/123456",
    });
    dbMock.createInternalMeetingBooking.mockResolvedValue({ ok: true, booking: created });

    const router = createRouter(deps);
    const out = await call(
      router.bookings.create,
      {
        title: "Demo Revenue OS",
        startsAt: "2026-11-24T13:00:00.000Z",
        durationMinutes: 30,
        timezone: "America/Sao_Paulo",
        guestName: "Carlos",
        guestEmail: "carlos@acme.com.br",
        guestCompany: "Acme Brasil",
        meetingUrl: "https://zoom.us/j/123456",
      },
      { context: { actor } },
    );

    expect(adaptersMock.createExternalCalendarEvent).not.toHaveBeenCalled();
    expect(dbMock.createInternalMeetingBooking).toHaveBeenCalledWith(
      deps.prisma,
      "space-1",
      "user-1",
      expect.objectContaining({ meetingUrl: "https://zoom.us/j/123456" }),
      undefined,
    );
    expect(out.meetingUrl).toBe("https://zoom.us/j/123456");
    expect(notify).toHaveBeenCalledWith("space-1");
  });

  it("generates a meeting link via connected Google Calendar / Outlook when generateMeetingLink is true", async () => {
    const { deps } = makeDeps();
    adaptersMock.createExternalCalendarEvent.mockResolvedValue({
      ok: true,
      provider: "googlecalendar",
      externalEventId: "gcal-ev-42",
      meetingUrl: "https://meet.google.com/xyz-1234-abc",
      htmlLink: "https://calendar.google.com/event?eid=42",
    });
    const created = makeBookingDto({
      externalEventId: "gcal-ev-42",
      externalProvider: "googlecalendar",
      meetingUrl: "https://meet.google.com/xyz-1234-abc",
    });
    dbMock.createInternalMeetingBooking.mockResolvedValue({ ok: true, booking: created });

    const router = createRouter(deps);
    const out = await call(
      router.bookings.create,
      {
        title: "Kickoff",
        startsAt: "2026-11-24T13:00:00.000Z",
        durationMinutes: 45,
        timezone: "America/Sao_Paulo",
        guestName: "Carlos",
        guestEmail: "carlos@acme.com.br",
        guestCompany: "Acme Brasil",
        generateMeetingLink: true,
        calendarProvider: "googlecalendar",
      },
      { context: { actor } },
    );

    expect(adaptersMock.createExternalCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ prisma: deps.prisma }),
      expect.objectContaining({
        spaceId: "space-1",
        userId: "user-1",
        preferredProvider: "googlecalendar",
        generateMeetingLink: true,
      }),
    );
    expect(dbMock.createInternalMeetingBooking).toHaveBeenCalledWith(
      deps.prisma,
      "space-1",
      "user-1",
      expect.anything(),
      {
        meetingUrl: "https://meet.google.com/xyz-1234-abc",
        externalEventId: "gcal-ev-42",
        externalProvider: "googlecalendar",
      },
    );
    expect(out.meetingUrl).toBe("https://meet.google.com/xyz-1234-abc");
  });

  it("refuses generateMeetingLink cleanly when no external calendar is connected", async () => {
    const { deps } = makeDeps();
    adaptersMock.createExternalCalendarEvent.mockResolvedValue({
      ok: false,
      reason: "no_connection",
    });

    const router = createRouter(deps);
    await expect(
      call(
        router.bookings.create,
        {
          title: "Kickoff",
          startsAt: "2026-11-24T13:00:00.000Z",
          durationMinutes: 30,
          timezone: "America/Sao_Paulo",
          guestName: "Carlos",
          guestEmail: "carlos@acme.com.br",
          guestCompany: "Acme Brasil",
          generateMeetingLink: true,
        },
        { context: { actor } },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(dbMock.createInternalMeetingBooking).not.toHaveBeenCalled();
  });

  it("returns connected calendar events scoped to the authenticated user and space", async () => {
    const { deps } = makeDeps();
    adaptersMock.listUserExternalCalendarEvents.mockResolvedValue({
      connectedCalendars: [{ connectionId: "conn-o", provider: "outlook", displayName: "Outlook" }],
      composioAvailable: true,
      events: [
        {
          id: "ev-1",
          provider: "outlook",
          title: "Review",
          startsAt: "2026-11-24T15:00:00.000Z",
          endsAt: "2026-11-24T15:30:00.000Z",
          allDay: false,
          meetingUrl: "https://teams.microsoft.com/l/meetup-join/review",
          htmlLink: null,
          location: null,
          attendees: [],
        },
      ],
      syncedAt: "2026-11-23T12:00:00.000Z",
      warning: null,
    });

    const router = createRouter(deps);
    const out = await call(
      router.bookings.calendarEvents,
      {
        from: "2026-11-23T00:00:00.000Z",
        to: "2026-11-30T00:00:00.000Z",
        timezone: "America/Sao_Paulo",
        forceRefresh: true,
      },
      { context: { actor } },
    );

    expect(adaptersMock.listUserExternalCalendarEvents).toHaveBeenCalledWith(
      expect.objectContaining({ prisma: deps.prisma }),
      expect.objectContaining({
        spaceId: "space-1",
        userId: "user-1",
        forceRefresh: true,
      }),
    );
    expect(out.connectedCalendars).toHaveLength(1);
    expect(out.events).toHaveLength(1);
  });

  it("deletes the linked external calendar event when a synced booking is cancelled", async () => {
    const { deps } = makeDeps();
    dbMock.updateMeetingBookingStatus.mockResolvedValue({
      ok: true,
      booking: makeBookingDto({ status: "cancelled" }),
      previousStatus: "scheduled",
      calendarSlug: "agenda-abc",
      sendEmailReminders: false,
      externalEventId: "gcal-ev-1",
      externalProvider: "googlecalendar",
    });

    const router = createRouter(deps);
    await call(
      router.bookings.updateStatus,
      { id: "bk-1", status: "cancelled" },
      { context: { actor } },
    );

    expect(adaptersMock.deleteExternalCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ prisma: deps.prisma }),
      {
        spaceId: "space-1",
        userId: "user-1",
        provider: "googlecalendar",
        externalEventId: "gcal-ev-1",
      },
    );
  });
});
