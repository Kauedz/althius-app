import type { ConnectorCall, ConnectorEvent, ConnectorProvider } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPOSIO_CALENDAR_TOOLS,
  createExternalCalendarEvent,
  deleteExternalCalendarEvent,
  invalidateExternalCalendarCache,
  listUserExternalCalendarEvents,
  updateExternalCalendarEvent,
} from "./composio-calendar.js";

type FakeConnection = {
  id: string;
  spaceId: string;
  userId: string;
  connectorId: string;
  provider: string;
  displayName: string;
  providerRef: string | null;
  status: string;
};

function makeFakeDeps(
  connections: FakeConnection[],
  handler: (call: ConnectorCall) => ConnectorEvent[],
) {
  const calls: ConnectorCall[] = [];
  const execute = vi.fn(async function* (call: ConnectorCall) {
    calls.push(call);
    for (const event of handler(call)) {
      yield event;
    }
  });
  const composio: Pick<ConnectorProvider, "execute"> = { execute };
  const prisma = {
    connection: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const providers = (where.provider as { in?: string[] } | undefined)?.in ?? [];
        return connections.filter(
          (c) =>
            c.spaceId === where.spaceId &&
            c.userId === where.userId &&
            c.connectorId === where.connectorId &&
            c.status === where.status &&
            providers.includes(c.provider),
        );
      }),
    },
  } as unknown as Pick<PrismaClient, "connection">;

  return {
    deps: {
      prisma,
      composio: vi.fn(async () => composio),
    },
    calls,
    execute,
  };
}

describe("composio-calendar adapter", () => {
  beforeEach(() => {
    invalidateExternalCalendarCache();
  });

  it("uses the official Composio tool slugs for Google Calendar and Outlook", () => {
    expect(COMPOSIO_CALENDAR_TOOLS.googlecalendar).toEqual({
      list: "GOOGLECALENDAR_EVENTS_LIST",
      create: "GOOGLECALENDAR_CREATE_EVENT",
      update: "GOOGLECALENDAR_PATCH_EVENT",
      delete: "GOOGLECALENDAR_DELETE_EVENT",
    });
    expect(COMPOSIO_CALENDAR_TOOLS.outlook).toEqual({
      list: "OUTLOOK_LIST_EVENTS",
      create: "OUTLOOK_CALENDAR_CREATE_EVENT",
      update: "OUTLOOK_UPDATE_CALENDAR_EVENT",
      delete: "OUTLOOK_CANCEL_EVENT",
    });
  });

  it("degrades cleanly with zero external calls when user has no calendar connected", async () => {
    const { deps, execute } = makeFakeDeps([], () => []);

    const listRes = await listUserExternalCalendarEvents(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
    });
    expect(listRes.connectedCalendars).toEqual([]);
    expect(listRes.events).toEqual([]);
    expect(listRes.syncedAt).toBeNull();
    expect(listRes.warning).toBeNull();
    expect(execute).not.toHaveBeenCalled();

    const createRes = await createExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      title: "Demo",
      startsAt: new Date("2026-11-24T13:00:00.000Z"),
      endsAt: new Date("2026-11-24T13:30:00.000Z"),
      timezone: "America/Sao_Paulo",
      generateMeetingLink: true,
    });
    expect(createRes).toEqual({ ok: false, reason: "no_connection" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("merges Google Calendar and Outlook events, caches for 5 min, and honors forceRefresh", async () => {
    const { deps, calls } = makeFakeDeps(
      [
        {
          id: "conn_gcal",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "googlecalendar",
          displayName: "Google Calendar",
          providerRef: "ca_gcal",
          status: "connected",
        },
        {
          id: "conn_outlook",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "outlook",
          displayName: "Outlook",
          providerRef: "ca_outlook",
          status: "connected",
        },
      ],
      (call) => {
        if (call.tool === COMPOSIO_CALENDAR_TOOLS.googlecalendar.list) {
          return [
            {
              type: "result",
              data: {
                data: {
                  items: [
                    {
                      id: "g_evt_1",
                      summary: "Alinhamento Google",
                      start: { dateTime: "2026-11-24T15:00:00Z" },
                      end: { dateTime: "2026-11-24T15:30:00Z" },
                      hangoutLink: "https://meet.google.com/aaa-bbbb-ccc",
                      htmlLink: "https://calendar.google.com/event?eid=1",
                      attendees: [{ email: "cliente@acme.com" }],
                    },
                  ],
                },
              },
            },
          ];
        }
        if (call.tool === COMPOSIO_CALENDAR_TOOLS.outlook.list) {
          return [
            {
              type: "result",
              data: {
                data: {
                  value: [
                    {
                      id: "o_evt_1",
                      subject: "Reunião Outlook Teams",
                      start: { dateTime: "2026-11-24T13:00:00", timeZone: "UTC" },
                      end: { dateTime: "2026-11-24T13:45:00", timeZone: "UTC" },
                      isAllDay: false,
                      onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/xyz" },
                      webLink: "https://outlook.office.com/calendar/item/1",
                      attendees: [{ emailAddress: { address: "lead@beta.com" } }],
                    },
                  ],
                },
              },
            },
          ];
        }
        return [];
      },
    );

    const t0 = new Date("2026-11-23T12:00:00.000Z");
    const first = await listUserExternalCalendarEvents(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
      now: t0,
    });

    expect(first.connectedCalendars.map((c) => c.provider)).toEqual(["googlecalendar", "outlook"]);
    expect(first.events.map((e) => e.id)).toEqual(["o_evt_1", "g_evt_1"]);
    expect(first.events[0]?.meetingUrl).toBe("https://teams.microsoft.com/l/meetup-join/xyz");
    expect(first.events[1]?.meetingUrl).toBe("https://meet.google.com/aaa-bbbb-ccc");
    expect(calls).toHaveLength(2);

    // Within 5 min TTL -> served from cache without hitting Composio again
    const cached = await listUserExternalCalendarEvents(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
      now: new Date(t0.getTime() + 60_000),
    });
    expect(cached.events).toHaveLength(2);
    expect(calls).toHaveLength(2);

    // forceRefresh bypasses cache
    await listUserExternalCalendarEvents(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
      forceRefresh: true,
      now: new Date(t0.getTime() + 65_000),
    });
    expect(calls).toHaveLength(4);
  });

  it("creates a Google Calendar event with Google Meet link via GOOGLECALENDAR_CREATE_EVENT", async () => {
    const { deps, calls } = makeFakeDeps(
      [
        {
          id: "conn_gcal",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "googlecalendar",
          displayName: "Google Calendar",
          providerRef: "ca_gcal",
          status: "connected",
        },
      ],
      () => [
        {
          type: "result",
          data: {
            data: {
              id: "gcal_evt_42",
              conferenceData: {
                entryPoints: [
                  { entryPointType: "video", uri: "https://meet.google.com/generated-meet" },
                ],
              },
            },
          },
        },
      ],
    );

    const created = await createExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      title: "Demo Acme",
      description: "Apresentação",
      startsAt: new Date("2026-11-24T13:00:00.000Z"), // 10:00 America/Sao_Paulo
      endsAt: new Date("2026-11-24T14:30:00.000Z"), // 90 min -> 1h 30m
      timezone: "America/Sao_Paulo",
      attendees: [{ email: "carlos@acme.com", name: "Carlos" }],
      generateMeetingLink: true,
    });

    expect(created).toEqual({
      ok: true,
      provider: "googlecalendar",
      externalEventId: "gcal_evt_42",
      meetingUrl: "https://meet.google.com/generated-meet",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tool).toBe("GOOGLECALENDAR_CREATE_EVENT");
    expect(calls[0]?.args).toMatchObject({
      calendar_id: "primary",
      summary: "Demo Acme",
      start_datetime: "2026-11-24T10:00:00",
      timezone: "America/Sao_Paulo",
      event_duration_hour: 1,
      event_duration_minutes: 30,
      create_meeting_room: true,
      attendees: ["carlos@acme.com"],
    });
  });

  it("creates an Outlook event with Teams online meeting via OUTLOOK_CALENDAR_CREATE_EVENT", async () => {
    const { deps, calls } = makeFakeDeps(
      [
        {
          id: "conn_out",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "outlook",
          displayName: "Outlook",
          providerRef: "ca_out",
          status: "connected",
        },
      ],
      () => [
        {
          type: "result",
          data: {
            data: {
              id: "outlook_evt_99",
              onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/teams-99" },
            },
          },
        },
      ],
    );

    const created = await createExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      preferredProvider: "outlook",
      title: "Descoberta Beta",
      startsAt: new Date("2026-11-25T17:00:00.000Z"), // 14:00 America/Sao_Paulo
      endsAt: new Date("2026-11-25T17:30:00.000Z"),
      timezone: "America/Sao_Paulo",
      attendees: [{ email: "maria@beta.com", name: "Maria" }],
      generateMeetingLink: true,
    });

    expect(created).toEqual({
      ok: true,
      provider: "outlook",
      externalEventId: "outlook_evt_99",
      meetingUrl: "https://teams.microsoft.com/l/meetup-join/teams-99",
    });
    expect(calls[0]?.tool).toBe("OUTLOOK_CALENDAR_CREATE_EVENT");
    expect(calls[0]?.args).toMatchObject({
      subject: "Descoberta Beta",
      start_datetime: "2026-11-25T14:00:00",
      end_datetime: "2026-11-25T14:30:00",
      time_zone: "America/Sao_Paulo",
      is_online_meeting: true,
      online_meeting_provider: "teamsForBusiness",
    });
  });

  it("updates and deletes external calendar events on reschedule/cancel", async () => {
    const { deps, calls } = makeFakeDeps(
      [
        {
          id: "conn_gcal",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "googlecalendar",
          displayName: "Google Calendar",
          providerRef: "ca_gcal",
          status: "connected",
        },
      ],
      () => [{ type: "result", data: { ok: true } }],
    );

    const updated = await updateExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      provider: "googlecalendar",
      externalEventId: "gcal_evt_42",
      startsAt: new Date("2026-11-25T13:00:00.000Z"),
      endsAt: new Date("2026-11-25T13:30:00.000Z"),
      timezone: "America/Sao_Paulo",
    });
    expect(updated).toBe(true);
    expect(calls[0]?.tool).toBe("GOOGLECALENDAR_PATCH_EVENT");

    const deleted = await deleteExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      provider: "googlecalendar",
      externalEventId: "gcal_evt_42",
    });
    expect(deleted).toBe(true);
    expect(calls[1]?.tool).toBe("GOOGLECALENDAR_DELETE_EVENT");
  });

  it("lists, updates and cancels Outlook events via the official OUTLOOK_ slugs", async () => {
    const { deps, calls } = makeFakeDeps(
      [
        {
          id: "conn_outlook",
          spaceId: "sp_1",
          userId: "u_1",
          connectorId: "composio",
          provider: "outlook",
          displayName: "Outlook",
          providerRef: "ca_outlook",
          status: "connected",
        },
      ],
      (call) => {
        if (call.tool === "OUTLOOK_LIST_EVENTS") {
          return [{ type: "result", data: { value: [] } }];
        }
        return [{ type: "result", data: { ok: true } }];
      },
    );

    const listed = await listUserExternalCalendarEvents(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
    });
    expect(listed.events).toEqual([]);
    expect(calls[0]?.tool).toBe("OUTLOOK_LIST_EVENTS");
    expect(calls[0]?.args).toMatchObject({ user_id: "me" });

    const updated = await updateExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      provider: "outlook",
      externalEventId: "outlook_evt_99",
      startsAt: new Date("2026-11-25T17:00:00.000Z"),
      endsAt: new Date("2026-11-25T17:30:00.000Z"),
      timezone: "America/Sao_Paulo",
    });
    expect(updated).toBe(true);
    expect(calls[1]?.tool).toBe("OUTLOOK_UPDATE_CALENDAR_EVENT");
    expect(calls[1]?.args).toMatchObject({
      user_id: "me",
      event_id: "outlook_evt_99",
      start_datetime: "2026-11-25T14:00:00",
      end_datetime: "2026-11-25T14:30:00",
      time_zone: "America/Sao_Paulo",
    });

    const deleted = await deleteExternalCalendarEvent(deps, {
      spaceId: "sp_1",
      userId: "u_1",
      provider: "outlook",
      externalEventId: "outlook_evt_99",
    });
    expect(deleted).toBe(true);
    expect(calls[2]?.tool).toBe("OUTLOOK_CANCEL_EVENT");
    expect(calls[2]?.args).toEqual({
      user_id: "me",
      event_id: "outlook_evt_99",
    });
  });
});
