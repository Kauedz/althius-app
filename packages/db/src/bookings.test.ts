import { describe, expect, it } from "vitest";
import {
  attachExternalCalendarEventToBooking,
  cancelBookingByToken,
  createInternalMeetingBooking,
  createPublicBookingAtomic,
  listMeetingBookings,
  rescheduleBookingByToken,
  updateMeetingBookingStatus,
} from "./bookings.js";
import type { PrismaClient } from "./client.js";
import { emitFunnelEvent } from "./funnel-events.js";

function createFakeBookingPrisma(options?: {
  hosts?: Array<{ id: string; name: string }>;
  initialAccounts?: Array<{
    id: string;
    spaceId: string;
    name: string;
    domain: string | null;
    stage: string;
  }>;
  bufferMinutes?: number;
}) {
  const hosts = options?.hosts ?? [{ id: "host-1", name: "Ana Silva" }];
  let nextId = 1;
  const uid = (prefix: string) => `${prefix}_${nextId++}`;

  const calendars = [
    {
      id: "cal_1",
      spaceId: "sp_1",
      name: "Demonstração 30 min",
      description: "Conversa inicial",
      slug: "demo-comercial-1234",
      active: true,
      durationMinutes: 30,
      bufferMinutes: options?.bufferMinutes ?? 10,
      timezone: "America/Sao_Paulo",
      minNoticeMinutes: 60,
      maxAdvanceDays: 30,
      availableDays: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "18:00",
      skipBrazilHolidays: true,
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      hostUserIds: hosts.map((h) => h.id),
      roundRobinCursor: 0,
      sendEmailReminders: true,
      sendWhatsappReminders: false,
      createdByUserId: hosts[0]!.id,
      createdAt: new Date("2026-11-20T12:00:00.000Z"),
      updatedAt: new Date("2026-11-20T12:00:00.000Z"),
      space: { name: "Althius Studio" },
    },
  ];

  const accounts: Array<{
    id: string;
    spaceId: string;
    name: string;
    domain: string | null;
    legalIdentifier: string | null;
    segment: string | null;
    fit: string | null;
    stage: string;
    archivedAt: Date | null;
    wonAt: Date | null;
    assignedUserId: string | null;
    createdByBotId: string | null;
    createdByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
    contacts: unknown[];
    signals: unknown[];
    interactions: unknown[];
  }> = (options?.initialAccounts ?? []).map((a) => ({
    ...a,
    legalIdentifier: null,
    segment: null,
    fit: null,
    archivedAt: null,
    wonAt: null,
    assignedUserId: hosts[0]!.id,
    createdByBotId: null,
    createdByUserId: hosts[0]!.id,
    createdAt: new Date("2026-11-10T10:00:00.000Z"),
    updatedAt: new Date("2026-11-10T10:00:00.000Z"),
    contacts: [],
    signals: [],
    interactions: [],
  }));

  const contacts: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    name: string;
    role: string | null;
    email: string | null;
    phone: string | null;
    linkedinUrl: string | null;
    photo: string | null;
    committeeRole: string | null;
    committeeStatus: string | null;
    provenance: unknown;
    createdByBotId: string | null;
    createdByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
    handles: Array<{
      id: string;
      kind: string;
      value: string;
      label: string | null;
      position: number;
    }>;
  }> = [];

  const interactions: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    contactId: string | null;
    kind: string;
    channel: string | null;
    occurredAt: Date;
    note: string | null;
    address: string | null;
    origin: string | null;
    createdByBotId: string | null;
    createdByUserId: string | null;
  }> = [];

  const bookings: Array<{
    id: string;
    spaceId: string;
    calendarId: string;
    hostUserId: string;
    accountId: string | null;
    contactId: string | null;
    interactionId: string | null;
    guestName: string;
    guestEmail: string;
    guestCompany: string;
    guestPhone: string | null;
    notes: string | null;
    startsAt: Date;
    endsAt: Date;
    timezone: string;
    meetingUrl: string | null;
    status: string;
    cancelReason: string | null;
    manageToken: string;
    confirmationSentAt: Date | null;
    reminder24hSentAt: Date | null;
    reminder1hSentAt: Date | null;
    noShowDetectedAt: Date | null;
    cancelledAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  const funnelEvents: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    eventType: string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
    occurredAt: Date;
  }> = [];

  const activeHostLocks = new Map<string, Promise<void>>();
  const usersById = new Map(hosts.map((h) => [h.id, h]));

  const decorateBooking = (b: (typeof bookings)[number]) => {
    const cal = calendars.find((c) => c.id === b.calendarId)!;
    const acc = accounts.find((a) => a.id === b.accountId) ?? null;
    const contact = contacts.find((c) => c.id === b.contactId) ?? null;
    return {
      ...b,
      calendar: cal,
      hostUser: { name: usersById.get(b.hostUserId)?.name ?? "Anfitrião" },
      account: acc ? { name: acc.name } : null,
      contact: contact ? { name: contact.name } : null,
      space: cal.space,
    };
  };

  const prisma = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(prisma),
    $executeRawUnsafe: async (_sql: string, key: string) => {
      // Simulate per-host advisory lock serialization.
      const prev = activeHostLocks.get(key) ?? Promise.resolve();
      let release!: () => void;
      const current = new Promise<void>((resolve) => {
        release = resolve;
      });
      activeHostLocks.set(
        key,
        prev.then(() => current),
      );
      await prev;
      // Release asynchronously after microtask queue when transaction completes.
      queueMicrotask(() => release());
      return 1;
    },
    user: {
      findFirst: async ({ where }: { where: { id: string } }) => usersById.get(where.id) ?? null,
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => usersById.get(id)).filter(Boolean),
    },
    bookingCalendar: {
      findFirst: async ({
        where,
      }: {
        where: { slug?: string; active?: boolean; id?: string; spaceId?: string };
      }) =>
        calendars.find(
          (c) =>
            (where.spaceId === undefined || c.spaceId === where.spaceId) &&
            (where.slug === undefined || c.slug === where.slug) &&
            (where.active === undefined || c.active === where.active) &&
            (where.id === undefined || c.id === where.id),
        ) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const cal = {
          id: uid("cal"),
          roundRobinCursor: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          space: { name: "Althius Studio" },
          ...(data as Record<string, unknown>),
        } as (typeof calendars)[number];
        calendars.push(cal);
        return cal;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof calendars)[number]>;
      }) => {
        const cal = calendars.find((c) => c.id === where.id)!;
        Object.assign(cal, data, { updatedAt: new Date() });
        return cal;
      },
    },
    meetingBooking: {
      findMany: async ({
        where,
      }: {
        where: {
          spaceId?: string;
          calendarId?: string;
          accountId?: string;
          hostUserId?: string | { in: string[] };
          status?: string;
          startsAt?: { gte?: Date; lte?: Date; lt?: Date };
          endsAt?: { gt?: Date };
        };
      }) =>
        bookings
          .filter((b) => {
            if (where.spaceId && b.spaceId !== where.spaceId) return false;
            if (where.calendarId && b.calendarId !== where.calendarId) return false;
            if (where.accountId && b.accountId !== where.accountId) return false;
            if (typeof where.hostUserId === "string" && b.hostUserId !== where.hostUserId)
              return false;
            if (
              where.hostUserId &&
              typeof where.hostUserId === "object" &&
              where.hostUserId.in &&
              !where.hostUserId.in.includes(b.hostUserId)
            )
              return false;
            if (where.status && b.status !== where.status) return false;
            if (where.startsAt?.gte && !(b.startsAt >= where.startsAt.gte)) return false;
            if (where.startsAt?.lte && !(b.startsAt <= where.startsAt.lte)) return false;
            if (where.startsAt?.lt && !(b.startsAt < where.startsAt.lt)) return false;
            if (where.endsAt?.gt && !(b.endsAt > where.endsAt.gt)) return false;
            return true;
          })
          .map(decorateBooking),
      findFirst: async ({
        where,
      }: {
        where: { id?: string; spaceId?: string; manageToken?: string; calendar?: { slug: string } };
      }) => {
        const found = bookings.find((b) => {
          if (where.id && b.id !== where.id) return false;
          if (where.spaceId && b.spaceId !== where.spaceId) return false;
          if (where.manageToken && b.manageToken !== where.manageToken) return false;
          if (where.calendar?.slug) {
            const cal = calendars.find((c) => c.id === b.calendarId);
            if (!cal || cal.slug !== where.calendar.slug) return false;
          }
          return true;
        });
        return found ? decorateBooking(found) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        // Enforce partial unique index (hostUserId, startsAt) WHERE status = 'scheduled'
        const duplicate = bookings.find(
          (b) =>
            b.status === "scheduled" &&
            b.hostUserId === data.hostUserId &&
            b.startsAt.getTime() === (data.startsAt as Date).getTime(),
        );
        if (duplicate) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const defaults = {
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
        };
        const row = {
          ...defaults,
          ...(data as Partial<(typeof bookings)[number]>),
        } as (typeof bookings)[number];
        bookings.push(row);
        return decorateBooking(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = bookings.find((b) => b.id === where.id)!;
        const nextHost = (data.hostUserId as string | undefined) ?? row.hostUserId;
        const nextStartsAt = (data.startsAt as Date | undefined) ?? row.startsAt;
        const nextStatus = (data.status as string | undefined) ?? row.status;
        if (nextStatus === "scheduled") {
          const dup = bookings.find(
            (b) =>
              b.id !== row.id &&
              b.status === "scheduled" &&
              b.hostUserId === nextHost &&
              b.startsAt.getTime() === nextStartsAt.getTime(),
          );
          if (dup) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        Object.assign(row, data, { updatedAt: new Date() });
        return decorateBooking(row);
      },
    },
    targetAccount: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        return (
          accounts.find((a) => {
            if (where.id && a.id !== where.id) return false;
            if (where.spaceId && a.spaceId !== where.spaceId) return false;
            if (where.archivedAt === null && a.archivedAt !== null) return false;
            if (Array.isArray(where.OR)) {
              const matched = where.OR.some((cond: Record<string, unknown>) => {
                if (cond.domain && a.domain === cond.domain) return true;
                if (
                  cond.name &&
                  typeof cond.name === "object" &&
                  "equals" in cond.name &&
                  a.name.toLowerCase() ===
                    String((cond.name as { equals: string }).equals).toLowerCase()
                ) {
                  return true;
                }
                return false;
              });
              if (!matched) return false;
            }
            return true;
          }) ?? null
        );
      },
      findMany: async ({ where }: { where: { spaceId: string } }) =>
        accounts.filter((a) => a.spaceId === where.spaceId && a.archivedAt === null),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const row = {
          id: uid("acc"),
          spaceId: String(data.spaceId),
          name: String(data.name),
          domain: (data.domain as string | null) ?? null,
          legalIdentifier: (data.legalIdentifier as string | null) ?? null,
          segment: (data.segment as string | null) ?? null,
          fit: (data.fit as string | null) ?? null,
          stage: String(data.stage ?? "discovery"),
          archivedAt: null,
          wonAt: null,
          assignedUserId: (data.assignedUserId as string | null) ?? null,
          createdByBotId: null,
          createdByUserId: (data.createdByUserId as string | null) ?? null,
          createdAt: now,
          updatedAt: now,
          contacts: [],
          signals: [],
          interactions: [],
        };
        accounts.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; spaceId: string };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const a of accounts) {
          if (a.id === where.id && a.spaceId === where.spaceId) {
            Object.assign(a, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    targetContact: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const found = contacts.find((c) => {
          if (where.id && c.id !== where.id) return false;
          if (where.spaceId && c.spaceId !== where.spaceId) return false;
          if (where.accountId && c.accountId !== where.accountId) return false;
          if (where.email && c.email !== where.email) return false;
          if (Array.isArray(where.OR)) {
            const ok = where.OR.some((cond: Record<string, unknown>) => {
              if (cond.email && c.email === cond.email) return true;
              if (cond.handles && typeof cond.handles === "object" && "some" in cond.handles) {
                const some = (cond.handles as { some: { kind: string; value: string } }).some;
                return c.handles.some((h) => h.kind === some.kind && h.value === some.value);
              }
              return false;
            });
            if (!ok) return false;
          }
          return true;
        });
        if (!found) return null;
        const acc = accounts.find((a) => a.id === found.accountId)!;
        return { ...found, account: { id: acc.id, name: acc.name, stage: acc.stage } };
      },
      findMany: async ({ where }: { where: { accountId: string; spaceId: string } }) =>
        contacts
          .filter((c) => c.accountId === where.accountId && c.spaceId === where.spaceId)
          .map((c) => ({
            ...c,
            account: { name: accounts.find((a) => a.id === c.accountId)?.name ?? "" },
          })),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: uid("ct"),
          spaceId: String(data.spaceId),
          accountId: String(data.accountId),
          name: String(data.name),
          role: null,
          email: (data.email as string | null) ?? null,
          phone: (data.phone as string | null) ?? null,
          linkedinUrl: null,
          photo: null,
          committeeRole: null,
          committeeStatus: null,
          provenance: null,
          createdByBotId: null,
          createdByUserId: (data.createdByUserId as string | null) ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
          handles: [],
        };
        contacts.push(row);
        const acc = accounts.find((a) => a.id === row.accountId)!;
        return { ...row, account: { name: acc.name } };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = contacts.find((c) => c.id === where.id)!;
        Object.assign(row, data, { updatedAt: new Date() });
        const acc = accounts.find((a) => a.id === row.accountId)!;
        return { ...row, account: { name: acc.name } };
      },
    },
    targetContactHandle: {
      create: async ({
        data,
      }: {
        data: {
          contactId: string;
          kind: string;
          value: string;
          label: string | null;
          position: number;
        };
      }) => {
        const contact = contacts.find((c) => c.id === data.contactId)!;
        if (contact.handles.some((h) => h.kind === data.kind && h.value === data.value)) {
          throw Object.assign(new Error("Duplicate"), { code: "P2002" });
        }
        const h = { id: uid("hdl"), ...data };
        contact.handles.push(h);
        return h;
      },
    },
    targetInteraction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: uid("int"),
          spaceId: String(data.spaceId),
          accountId: String(data.accountId),
          contactId: (data.contactId as string | null) ?? null,
          kind: String(data.kind),
          channel: (data.channel as string | null) ?? null,
          occurredAt: (data.occurredAt as Date) ?? new Date(),
          note: (data.note as string | null) ?? null,
          address: (data.address as string | null) ?? null,
          origin: (data.origin as string | null) ?? null,
          createdByBotId: null,
          createdByUserId: (data.createdByUserId as string | null) ?? null,
        };
        interactions.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; spaceId: string };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const item of interactions) {
          if (item.id === where.id && item.spaceId === where.spaceId) {
            Object.assign(item, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    targetSequence: {
      updateMany: async () => ({ count: 0 }),
    },
    funnelEvent: {
      create: async ({
        data,
      }: {
        data: {
          spaceId: string;
          accountId: string;
          eventType: string;
          idempotencyKey: string;
          payload: Record<string, unknown>;
          occurredAt?: Date;
        };
      }) => {
        if (
          funnelEvents.some(
            (e) => e.spaceId === data.spaceId && e.idempotencyKey === data.idempotencyKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const row = {
          id: uid("fev"),
          spaceId: data.spaceId,
          accountId: data.accountId,
          eventType: data.eventType,
          idempotencyKey: data.idempotencyKey,
          payload: data.payload,
          occurredAt: data.occurredAt ?? new Date(),
        };
        funnelEvents.push(row);
        return { id: row.id };
      },
    },
  } as unknown as PrismaClient;

  return { prisma, calendars, accounts, contacts, interactions, bookings, funnelEvents };
}

describe("bookings database layer", () => {
  const NOW = new Date("2026-11-23T11:00:00.000Z"); // Monday 08:00 America/Sao_Paulo
  const SLOT_10H_SP = "2026-11-23T13:00:00.000Z"; // Monday 10:00 America/Sao_Paulo
  const SLOT_11H_SP = "2026-11-23T14:00:00.000Z"; // Monday 11:00 America/Sao_Paulo

  it("creates account + contact + meeting interaction + emits meeting_booked once (idempotent)", async () => {
    const { prisma, accounts, contacts, interactions, funnelEvents } = createFakeBookingPrisma();

    const result = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      {
        startsAt: SLOT_10H_SP,
        guestName: "Carlos Mendes",
        guestEmail: "carlos@acme-logistica.com.br",
        guestCompany: "Acme Logística",
        guestPhone: "11999998888",
        notes: "Queremos ver a agenda",
      },
      NOW,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.stage).toBe("meeting");
    expect(accounts[0]?.domain).toBe("acme-logistica.com.br");
    expect(contacts).toHaveLength(1);
    expect(contacts[0]?.email).toBe("carlos@acme-logistica.com.br");
    expect(contacts[0]?.phone).toBe("11999998888");
    expect(interactions).toHaveLength(1);
    expect(interactions[0]?.kind).toBe("meeting");
    expect(interactions[0]?.origin).toBe("booking");

    // meeting_booked emitted exactly once (not duplicated by meeting_logged)
    expect(funnelEvents.filter((e) => e.eventType === "meeting_booked")).toHaveLength(1);
    expect(funnelEvents.filter((e) => e.eventType === "meeting_logged")).toHaveLength(0);

    // Re-emitting meeting_booked for the same bookingId is idempotent (deduplicated)
    const duplicateEmit = await emitFunnelEvent(prisma, {
      spaceId: "sp_1",
      accountId: result.accountId,
      eventType: "meeting_booked",
      factId: result.booking.id,
      payload: {
        bookingId: result.booking.id,
        contactId: result.contactId,
        startsAt: SLOT_10H_SP,
      },
    });
    expect(duplicateEmit.emitted).toBe(false);
    expect(funnelEvents.filter((e) => e.eventType === "meeting_booked")).toHaveLength(1);
  });

  it("advances pre-meeting account stage to meeting, and never changes discarded or in_crm", async () => {
    const { prisma, accounts, interactions, funnelEvents } = createFakeBookingPrisma({
      hosts: [
        { id: "host-1", name: "Ana" },
        { id: "host-2", name: "Bruno" },
        { id: "host-3", name: "Carla" },
      ],
      initialAccounts: [
        { id: "acc_fit", spaceId: "sp_1", name: "Fit Co", domain: "fitco.com", stage: "fit" },
        {
          id: "acc_disc",
          spaceId: "sp_1",
          name: "Discarded Co",
          domain: "discarded.com",
          stage: "discarded",
        },
        {
          id: "acc_crm",
          spaceId: "sp_1",
          name: "External Co",
          domain: "extco.com",
          stage: "in_crm",
        },
      ],
    });

    const r1 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      { startsAt: SLOT_10H_SP, guestName: "A", guestEmail: "a@fitco.com", guestCompany: "Fit Co" },
      NOW,
    );
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.stageAdvanced).toBe(true);
      expect(r1.accountStage).toBe("meeting");
    }
    expect(accounts.find((a) => a.id === "acc_fit")?.stage).toBe("meeting");
    expect(
      funnelEvents.some(
        (e) => e.accountId === "acc_fit" && e.eventType === "account_stage_changed",
      ),
    ).toBe(true);

    const r2 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      {
        startsAt: SLOT_10H_SP,
        guestName: "B",
        guestEmail: "b@discarded.com",
        guestCompany: "Discarded Co",
      },
      NOW,
    );
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.stageAdvanced).toBe(false);
      expect(r2.stagePreservedReason).toBe("discarded");
    }
    expect(accounts.find((a) => a.id === "acc_disc")?.stage).toBe("discarded");

    const r3 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      {
        startsAt: SLOT_10H_SP,
        guestName: "C",
        guestEmail: "c@extco.com",
        guestCompany: "External Co",
      },
      NOW,
    );
    expect(r3.ok).toBe(true);
    if (r3.ok) {
      expect(r3.stageAdvanced).toBe(false);
      expect(r3.stagePreservedReason).toBe("in_crm");
    }
    expect(accounts.find((a) => a.id === "acc_crm")?.stage).toBe("in_crm");
    expect(interactions).toHaveLength(3);
  });

  it("prevents concurrent double-booking for the same host on the same slot", async () => {
    const { prisma, bookings } = createFakeBookingPrisma({
      hosts: [{ id: "host-1", name: "Ana Silva" }],
    });

    const [first, second] = await Promise.all([
      createPublicBookingAtomic(
        prisma,
        "demo-comercial-1234",
        {
          startsAt: SLOT_10H_SP,
          guestName: "Pessoa Um",
          guestEmail: "um@empresa1.com",
          guestCompany: "Empresa Um",
        },
        NOW,
      ),
      createPublicBookingAtomic(
        prisma,
        "demo-comercial-1234",
        {
          startsAt: SLOT_10H_SP,
          guestName: "Pessoa Dois",
          guestEmail: "dois@empresa2.com",
          guestCompany: "Empresa Dois",
        },
        NOW,
      ),
    ]);

    const outcomes = [first, second];
    expect(outcomes.filter((r) => r.ok)).toHaveLength(1);
    expect(outcomes.filter((r) => !r.ok && r.code === "slot_unavailable")).toHaveLength(1);
    expect(bookings).toHaveLength(1);
  });

  it("distributes fairly with round-robin across 2 hosts and rejects a 3rd booking on the same slot", async () => {
    const { prisma } = createFakeBookingPrisma({
      hosts: [
        { id: "host-a", name: "Alice" },
        { id: "host-b", name: "Bruno" },
      ],
    });

    const b1 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      { startsAt: SLOT_10H_SP, guestName: "G1", guestEmail: "g1@c1.com", guestCompany: "C1" },
      NOW,
    );
    const b2 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      { startsAt: SLOT_10H_SP, guestName: "G2", guestEmail: "g2@c2.com", guestCompany: "C2" },
      NOW,
    );
    const b3 = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      { startsAt: SLOT_10H_SP, guestName: "G3", guestEmail: "g3@c3.com", guestCompany: "C3" },
      NOW,
    );

    expect(b1.ok && b1.hostUserId).toBe("host-a");
    expect(b2.ok && b2.hostUserId).toBe("host-b");
    expect(b3.ok).toBe(false);
    if (!b3.ok) expect(b3.code).toBe("slot_unavailable");
  });

  it("frees the slot on cancel by token and supports token-based rescheduling without login", async () => {
    const { prisma, interactions, funnelEvents } = createFakeBookingPrisma();

    const booked = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      {
        startsAt: SLOT_10H_SP,
        guestName: "Maria",
        guestEmail: "maria@beta.com",
        guestCompany: "Beta",
      },
      NOW,
    );
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    // Reschedule from 10:00 to 11:00 using manage token
    const rescheduled = await rescheduleBookingByToken(
      prisma,
      "demo-comercial-1234",
      booked.manageToken,
      SLOT_11H_SP,
      NOW,
    );
    expect(rescheduled.ok).toBe(true);
    if (rescheduled.ok) {
      expect(rescheduled.booking.startsAt).toBe(SLOT_11H_SP);
    }
    expect(interactions[0]?.occurredAt.toISOString()).toBe(SLOT_11H_SP);

    // Cancel via manage token -> emits meeting_cancelled and frees 11:00
    const cancelled = await cancelBookingByToken(
      prisma,
      "demo-comercial-1234",
      booked.manageToken,
      "Imprevisto",
      NOW,
    );
    expect(cancelled.ok).toBe(true);
    expect(funnelEvents.filter((e) => e.eventType === "meeting_cancelled")).toHaveLength(1);

    // Another visitor can now book the freed 11:00 slot!
    const rebooked = await createPublicBookingAtomic(
      prisma,
      "demo-comercial-1234",
      {
        startsAt: SLOT_11H_SP,
        guestName: "João",
        guestEmail: "joao@gamma.com",
        guestCompany: "Gamma",
      },
      NOW,
    );
    expect(rebooked.ok).toBe(true);
    if (!rebooked.ok) return;

    // Marking no_show internally emits meeting_no_show
    const marked = await updateMeetingBookingStatus(
      prisma,
      "sp_1",
      { id: rebooked.booking.id, status: "no_show" },
      NOW,
    );
    expect(marked.ok).toBe(true);
    expect(funnelEvents.filter((e) => e.eventType === "meeting_no_show")).toHaveLength(1);
  });

  it("regression: creates an internal meeting with pasted link and returns it immediately in listMeetingBookings", async () => {
    const { prisma, interactions } = createFakeBookingPrisma();
    const created = await createInternalMeetingBooking(
      prisma,
      "sp_1",
      "host-1",
      {
        title: "Demo comercial Acme",
        guestName: "Renata Alves",
        guestEmail: "renata@acme.com.br",
        guestCompany: "Acme Brasil",
        startsAt: SLOT_10H_SP,
        durationMinutes: 45,
        timezone: "America/Sao_Paulo",
        meetingUrl: "https://meet.google.com/reg-test-123",
        generateMeetingLink: false,
      },
      undefined,
      NOW,
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.booking.title).toBe("Demo comercial Acme");
    expect(created.booking.meetingUrl).toBe("https://meet.google.com/reg-test-123");
    expect(interactions[0]?.note).toContain("https://meet.google.com/reg-test-123");

    const listed = await listMeetingBookings(prisma, "sp_1", {
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
    });
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(created.booking.id);
    expect(listed[0]?.meetingUrl).toBe("https://meet.google.com/reg-test-123");

    // Attaching external calendar event persists externalEventId, provider, and updates interaction note
    await attachExternalCalendarEventToBooking(prisma, {
      spaceId: "sp_1",
      bookingId: created.booking.id,
      externalEventId: "evt_ext_9",
      externalProvider: "googlecalendar",
      meetingUrl: "https://meet.google.com/ext-gen-9",
    });
    const refreshed = await listMeetingBookings(prisma, "sp_1", {
      from: "2026-11-23T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
    });
    expect(refreshed[0]?.externalEventId).toBe("evt_ext_9");
    expect(refreshed[0]?.externalProvider).toBe("googlecalendar");
    expect(refreshed[0]?.meetingUrl).toBe("https://meet.google.com/ext-gen-9");
    expect(interactions[0]?.note).toContain("https://meet.google.com/ext-gen-9");
  });
});
