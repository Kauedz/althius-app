import type { ConnectorCall, ConnectorEvent, ConnectorProvider } from "@althius/adapter-kit";
import type { SequenceMessage, SequenceSender } from "@althius/adapters";
import type { PrismaClient } from "@althius/db";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountPublicBookingRoutes } from "./booking-public.js";

function createPublicBookingTestApp(options?: {
  hasEmailSender?: boolean;
  enabled?: boolean;
  calendarMeetingUrl?: string | null;
  connectedCalendarProvider?: "googlecalendar" | "outlook" | null;
  composioHandler?: (call: ConnectorCall) => ConnectorEvent[];
}) {
  let nextId = 1;
  const uid = (p: string) => `${p}_${nextId++}`;

  const calendar = {
    id: "cal_1",
    spaceId: "sp_secret_1",
    name: "Demo 30 min",
    description: "Apresentação rápida",
    slug: "demo-publico-1234",
    active: true,
    durationMinutes: 30,
    bufferMinutes: 0,
    timezone: "America/Sao_Paulo",
    minNoticeMinutes: 60,
    maxAdvanceDays: 14,
    availableDays: [1, 2, 3, 4, 5],
    windowStart: "09:00",
    windowEnd: "11:00",
    skipBrazilHolidays: true,
    meetingUrl:
      options?.calendarMeetingUrl !== undefined
        ? options.calendarMeetingUrl
        : "https://meet.google.com/abc-defg-hij",
    hostUserIds: ["host_1"],
    roundRobinCursor: 0,
    sendEmailReminders: true,
    sendWhatsappReminders: false,
    space: { name: "Althius Studio" },
  };

  const bookings: Array<Record<string, unknown>> = [];
  const accounts: Array<Record<string, unknown>> = [];
  const contacts: Array<Record<string, unknown>> = [];
  const interactions: Array<Record<string, unknown>> = [];
  const funnelEvents: Array<Record<string, unknown>> = [];
  const sentMessages: SequenceMessage[] = [];
  const hostLocks = new Map<string, Promise<void>>();

  const decorate = (b: Record<string, unknown>) => ({
    ...b,
    calendar,
    space: calendar.space,
    hostUser: { name: "Ana Silva" },
    account: accounts.find((a) => a.id === b.accountId) ?? null,
    contact: contacts.find((c) => c.id === b.contactId) ?? null,
  });

  const prisma = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
    $executeRawUnsafe: async (_sql: string, key: string) => {
      const prev = hostLocks.get(key) ?? Promise.resolve();
      let release!: () => void;
      const curr = new Promise<void>((resolve) => {
        release = resolve;
      });
      hostLocks.set(
        key,
        prev.then(() => curr),
      );
      await prev;
      queueMicrotask(() => release());
      return 1;
    },
    user: {
      findFirst: async () => ({ id: "host_1", name: "Ana Silva" }),
    },
    bookingCalendar: {
      findFirst: async ({ where }: { where: { slug?: string; active?: boolean } }) =>
        where.slug === calendar.slug && (where.active === undefined || calendar.active)
          ? calendar
          : null,
      update: async ({ data }: { data: { roundRobinCursor?: number } }) => {
        if (data.roundRobinCursor !== undefined) calendar.roundRobinCursor = data.roundRobinCursor;
        return calendar;
      },
    },
    meetingBooking: {
      findMany: async ({
        where,
      }: {
        where: {
          status?: string;
          hostUserId?: { in: string[] };
          startsAt?: { lt?: Date };
          endsAt?: { gt?: Date };
        };
      }) =>
        bookings
          .filter((b) => {
            if (where.status && b.status !== where.status) return false;
            if (where.hostUserId?.in && !where.hostUserId.in.includes(String(b.hostUserId)))
              return false;
            if (where.startsAt?.lt && !((b.startsAt as Date) < where.startsAt.lt)) return false;
            if (where.endsAt?.gt && !((b.endsAt as Date) > where.endsAt.gt)) return false;
            return true;
          })
          .map(decorate),
      findFirst: async ({
        where,
      }: {
        where: { id?: string; spaceId?: string; manageToken?: string; calendar?: { slug: string } };
      }) => {
        const found = bookings.find(
          (b) =>
            (!where.id || b.id === where.id) &&
            (!where.spaceId || b.spaceId === where.spaceId) &&
            (!where.manageToken || b.manageToken === where.manageToken) &&
            (!where.calendar?.slug || calendar.slug === where.calendar.slug),
        );
        return found ? decorate(found) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const dup = bookings.find(
          (b) =>
            b.status === "scheduled" &&
            b.hostUserId === data.hostUserId &&
            (b.startsAt as Date).getTime() === (data.startsAt as Date).getTime(),
        );
        if (dup) throw Object.assign(new Error("Unique"), { code: "P2002" });
        const row = {
          id: uid("bk"),
          cancelReason: null,
          confirmationSentAt: null,
          reminder24hSentAt: null,
          reminder1hSentAt: null,
          noShowDetectedAt: null,
          cancelledAt: null,
          completedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        bookings.push(row);
        return decorate(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = bookings.find((b) => b.id === where.id)!;
        Object.assign(row, data);
        return decorate(row);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const row = bookings.find((b) => b.id === where.id);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    targetAccount: {
      findFirst: async ({ where }: { where: { id?: string; spaceId?: string } }) =>
        where.id ? (accounts.find((a) => a.id === where.id) ?? null) : null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: uid("acc"),
          createdAt: new Date(),
          updatedAt: new Date(),
          archivedAt: null,
          contacts: [],
          signals: [],
          interactions: [],
          ...data,
        };
        accounts.push(row);
        return row;
      },
      updateMany: async () => ({ count: 1 }),
    },
    targetContact: {
      findFirst: async ({ where }: { where: { id?: string } }) =>
        contacts.find((c) => (where.id ? c.id === where.id : false)) ?? null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: uid("ct"),
          handles: [],
          account: { name: "Empresa" },
          createdAt: new Date(),
          ...data,
        };
        contacts.push(row);
        return row;
      },
    },
    targetContactHandle: { create: async () => ({ id: "hdl_1" }) },
    targetInteraction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: uid("int"), ...data };
        interactions.push(row);
        return row;
      },
      updateMany: async () => ({ count: 1 }),
    },
    targetSequence: { updateMany: async () => ({ count: 0 }) },
    funnelEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        funnelEvents.push(data);
        return { id: uid("fe") };
      },
    },
    connection: {
      findFirst: async () => (options?.hasEmailSender ? { userId: "host_1" } : null),
      findMany: async () =>
        options?.connectedCalendarProvider
          ? [
              {
                id: "conn_cal_1",
                provider: options.connectedCalendarProvider,
                displayName:
                  options.connectedCalendarProvider === "outlook" ? "Outlook" : "Google Calendar",
                providerRef: "ca_cal_1",
              },
            ]
          : [],
    },
    senderAccount: {
      findFirst: async () => null,
    },
    thread: {
      findFirst: async () => null,
    },
  } as unknown as PrismaClient;

  const outboundSender: SequenceSender = {
    send: async (msg) => {
      sentMessages.push(msg);
    },
  };

  const composioCalls: ConnectorCall[] = [];
  const composioProvider: Pick<ConnectorProvider, "execute"> = {
    execute: vi.fn(async function* (call: ConnectorCall) {
      composioCalls.push(call);
      const events = options?.composioHandler
        ? options.composioHandler(call)
        : [{ type: "result" as const, data: {} }];
      for (const ev of events) yield ev;
    }),
  };

  const now = new Date("2026-11-23T11:00:00.000Z"); // Mon 08:00 America/Sao_Paulo
  const app = new Hono();
  mountPublicBookingRoutes(app, {
    prisma,
    outboundSender,
    composio: async () => composioProvider,
    webOrigin: "https://app.example",
    now: () => now,
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });

  return { app, bookings, interactions, sentMessages, funnelEvents, composioCalls };
}

describe("public booking HTTP routes (/api/b/:slug)", () => {
  const SLOT_10H_SP = "2026-11-23T13:00:00.000Z";
  const SLOT_1030_SP = "2026-11-23T13:30:00.000Z";

  it("responds 404 when explicitly disabled via enabled: false", async () => {
    const app = new Hono();
    mountPublicBookingRoutes(app, {
      prisma: {} as unknown as PrismaClient,
      webOrigin: "https://app.example",
      enabled: false,
    });

    const getRes = await app.request("/api/b/demo-publico-1234");
    expect(getRes.status).toBe(404);
    const postRes = await app.request("/api/b/demo-publico-1234/book", { method: "POST" });
    expect(postRes.status).toBe(404);
  });

  it("lists only public calendar metadata and available slots without leaking internal IDs", async () => {
    const { app } = createPublicBookingTestApp();

    const bad = await app.request("/api/b/bad");
    expect(bad.status).toBe(404);

    const res = await app.request("/api/b/demo-publico-1234?days=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as {
      calendar: Record<string, unknown>;
      slots: Array<{ startsAt: string; localTime: string }>;
    };
    expect(body.calendar.name).toBe("Demo 30 min");
    expect(body.calendar.spaceName).toBe("Althius Studio");
    expect(body.calendar.spaceId).toBeUndefined();
    expect(body.calendar.hostUserIds).toBeUndefined();
    // Mon 09:00..11:00 SP (now is 08:00 SP, minNotice 60m -> 09:00, 09:30, 10:00, 10:30)
    expect(body.slots.map((s) => s.localTime)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("books a slot, hides it from availability, reschedules & cancels with token, and handles no email sender", async () => {
    const { app, sentMessages } = createPublicBookingTestApp({ hasEmailSender: false });

    const createRes = await app.request("/api/b/demo-publico-1234/book", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startsAt: SLOT_10H_SP,
        guestName: "Mariana Costa",
        guestEmail: "mariana@acme.com.br",
        guestCompany: "Acme Brasil",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      booking: { id: string; startsAt: string; manageToken: string; status: string };
    };
    expect(created.booking.status).toBe("scheduled");
    expect(created.booking.manageToken.length).toBeGreaterThanOrEqual(24);
    // No email sender connected -> zero emails sent, no error
    expect(sentMessages).toHaveLength(0);

    // 10:00 disappears from public slots
    const afterBook = await app.request("/api/b/demo-publico-1234?days=1");
    const afterBookJson = (await afterBook.json()) as { slots: Array<{ localTime: string }> };
    expect(afterBookJson.slots.map((s) => s.localTime)).not.toContain("10:00");

    // Token-based reschedule (no auth) from 10:00 to 10:30
    const resched = await app.request(
      `/api/b/demo-publico-1234/manage/${created.booking.manageToken}/reschedule`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ startsAt: SLOT_1030_SP }),
      },
    );
    expect(resched.status).toBe(200);
    const reschedJson = (await resched.json()) as { booking: { startsAt: string } };
    expect(reschedJson.booking.startsAt).toBe(SLOT_1030_SP);

    // Token-based cancel frees 10:30
    const cancel = await app.request(
      `/api/b/demo-publico-1234/manage/${created.booking.manageToken}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Conflito interno" }),
      },
    );
    expect(cancel.status).toBe(200);

    const afterCancel = await app.request("/api/b/demo-publico-1234?days=1");
    const afterCancelJson = (await afterCancel.json()) as { slots: Array<{ localTime: string }> };
    expect(afterCancelJson.slots.map((s) => s.localTime)).toContain("10:30");
  });

  it("rejects concurrent double-booking for the same slot (409) and sends confirmation email when sender exists", async () => {
    const { app, sentMessages } = createPublicBookingTestApp({ hasEmailSender: true });

    const req = (email: string) =>
      app.request("/api/b/demo-publico-1234/book", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startsAt: SLOT_10H_SP,
          guestName: "Visitante",
          guestEmail: email,
          guestCompany: "Empresa Teste",
        }),
      });

    const [r1, r2] = await Promise.all([req("a@emp1.com"), req("b@emp2.com")]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]?.channel).toBe("email");
    expect(sentMessages[0]?.subject).toContain("Reunião confirmada");
  });

  it("enforces per-IP rate limiting on public booking writes", async () => {
    const { app } = createPublicBookingTestApp();
    let got429 = false;
    for (let i = 0; i < 20; i += 1) {
      const res = await app.request("/api/b/demo-publico-1234/book", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.55",
        },
        body: JSON.stringify({ startsAt: "invalid", guestName: "X", guestEmail: "x@y.com" }),
      });
      if (res.status === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });

  it("creates an external Google Calendar event with Meet link on public booking and syncs reschedule/cancel", async () => {
    const { app, bookings, sentMessages, composioCalls } = createPublicBookingTestApp({
      hasEmailSender: true,
      calendarMeetingUrl: null,
      connectedCalendarProvider: "googlecalendar",
      composioHandler: (call) => {
        if (call.tool === "GOOGLECALENDAR_CREATE_EVENT") {
          return [
            {
              type: "result",
              data: {
                data: {
                  id: "gcal_pub_1",
                  hangoutLink: "https://meet.google.com/pub-link-123",
                },
              },
            },
          ];
        }
        return [{ type: "result", data: { ok: true } }];
      },
    });

    const createRes = await app.request("/api/b/demo-publico-1234/book", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startsAt: SLOT_10H_SP,
        guestName: "João Lima",
        guestEmail: "joao@cliente.com.br",
        guestCompany: "Cliente SA",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      booking: { id: string; meetingUrl: string | null; manageToken: string };
    };
    expect(created.booking.meetingUrl).toBe("https://meet.google.com/pub-link-123");
    expect(bookings[0]?.externalEventId).toBe("gcal_pub_1");
    expect(bookings[0]?.externalProvider).toBe("googlecalendar");
    expect(sentMessages[0]?.body).toContain("https://meet.google.com/pub-link-123");
    expect(composioCalls.map((c) => c.tool)).toEqual(["GOOGLECALENDAR_CREATE_EVENT"]);

    // Reschedule updates the external calendar event
    const resched = await app.request(
      `/api/b/demo-publico-1234/manage/${created.booking.manageToken}/reschedule`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ startsAt: SLOT_1030_SP }),
      },
    );
    expect(resched.status).toBe(200);
    expect(composioCalls.map((c) => c.tool)).toEqual([
      "GOOGLECALENDAR_CREATE_EVENT",
      "GOOGLECALENDAR_PATCH_EVENT",
    ]);

    // Cancel deletes the external calendar event
    const cancel = await app.request(
      `/api/b/demo-publico-1234/manage/${created.booking.manageToken}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Imprevisto" }),
      },
    );
    expect(cancel.status).toBe(200);
    expect(composioCalls.map((c) => c.tool)).toEqual([
      "GOOGLECALENDAR_CREATE_EVENT",
      "GOOGLECALENDAR_PATCH_EVENT",
      "GOOGLECALENDAR_DELETE_EVENT",
    ]);
  });

  it("degrades gracefully with zero external calls on public booking when host has no calendar connected", async () => {
    const { app, composioCalls } = createPublicBookingTestApp({
      hasEmailSender: false,
      calendarMeetingUrl: null,
      connectedCalendarProvider: null,
    });

    const createRes = await app.request("/api/b/demo-publico-1234/book", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startsAt: SLOT_10H_SP,
        guestName: "Sem Agenda",
        guestEmail: "sem@cliente.com.br",
        guestCompany: "Cliente Sem Cal",
      }),
    });
    expect(createRes.status).toBe(201);
    expect(composioCalls).toHaveLength(0);
  });
});
