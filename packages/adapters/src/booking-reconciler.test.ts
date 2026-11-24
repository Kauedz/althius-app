import type { PrismaClient } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import {
  isWithinWhatsappTransactionalHours,
  sendBookingTransactionalNotification,
} from "./booking-notifications.js";
import { reconcileMeetingBookings } from "./booking-reconciler.js";
import type { SequenceMessage, SequenceSender } from "./sequence-dispatch.js";

function createReconcilerFixture(options?: {
  hasEmailSender?: boolean;
  hasWhatsappSender?: boolean;
  sendWhatsappReminders?: boolean;
  hasActiveNoShowRoutine?: boolean;
}) {
  const bookings: Array<{
    id: string;
    spaceId: string;
    calendarId: string;
    hostUserId: string;
    accountId: string | null;
    contactId: string | null;
    guestName: string;
    guestEmail: string;
    guestCompany: string;
    guestPhone: string | null;
    startsAt: Date;
    endsAt: Date;
    timezone: string;
    meetingUrl: string | null;
    status: string;
    manageToken: string;
    reminder24hSentAt: Date | null;
    reminder1hSentAt: Date | null;
    noShowDetectedAt: Date | null;
    createdAt: Date;
    calendar: {
      slug: string;
      name: string;
      sendEmailReminders: boolean;
      sendWhatsappReminders: boolean;
    };
    space: { name: string };
    hostUser: { name: string };
  }> = [];

  const funnelEvents: Array<{ eventType: string; idempotencyKey: string; accountId: string }> = [];
  const createdSequences: Array<{ id: string; accountId: string; status: string; name: string }> =
    [];
  const threadMessages: Array<{ threadId: string; text: string; clientNonce: string | null }> = [];
  const sentMessages: SequenceMessage[] = [];

  const outboundSender: SequenceSender = {
    send: async (msg) => {
      sentMessages.push(msg);
    },
  };

  const prisma = {
    meetingBooking: {
      findMany: async ({
        where,
      }: {
        where: {
          status?: string;
          reminder24hSentAt?: null;
          reminder1hSentAt?: null;
          startsAt?: { gt?: Date; lte?: Date };
          endsAt?: { lte?: Date };
        };
      }) =>
        bookings.filter((b) => {
          if (where.status && b.status !== where.status) return false;
          if (where.reminder24hSentAt === null && b.reminder24hSentAt !== null) return false;
          if (where.reminder1hSentAt === null && b.reminder1hSentAt !== null) return false;
          if (where.startsAt?.gt && !(b.startsAt > where.startsAt.gt)) return false;
          if (where.startsAt?.lte && !(b.startsAt <= where.startsAt.lte)) return false;
          if (where.endsAt?.lte && !(b.endsAt <= where.endsAt.lte)) return false;
          return true;
        }),
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string;
          status?: string;
          reminder24hSentAt?: null;
          reminder1hSentAt?: null;
        };
        data: Record<string, unknown>;
      }) => {
        const row = bookings.find((b) => {
          if (b.id !== where.id) return false;
          if (where.status && b.status !== where.status) return false;
          if (where.reminder24hSentAt === null && b.reminder24hSentAt !== null) return false;
          if (where.reminder1hSentAt === null && b.reminder1hSentAt !== null) return false;
          return true;
        });
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    connection: {
      findFirst: async ({ where }: { where: { provider?: string } }) =>
        where.provider === "gmail" && options?.hasEmailSender ? { userId: "host-1" } : null,
    },
    senderAccount: {
      findFirst: async ({ where }: { where: { channel?: string } }) => {
        if (where.channel === "whatsapp" && options?.hasWhatsappSender) return { userId: "host-1" };
        return null;
      },
    },
    funnelSpaceConfig: {
      findUnique: async () => ({ enabled: true, autopilotSendEnabled: false }),
    },
    routine: {
      findMany: async () =>
        options?.hasActiveNoShowRoutine
          ? [
              {
                funnelTrigger: {
                  event: "meeting_no_show",
                  playbookId: "custom",
                  action: "draft_message",
                  filters: {},
                },
              },
            ]
          : [],
    },
    targetAccount: {
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => ({
        id: where.id,
        archivedAt: null,
      }),
    },
    targetContact: {
      findMany: async () => [{ id: "ct-1" }],
    },
    targetSequence: {
      findFirst: async ({ where }: { where: { accountId: string; status: string } }) =>
        createdSequences.find(
          (s) => s.accountId === where.accountId && s.status === where.status,
        ) ?? null,
      create: async ({ data }: { data: { accountId: string; name: string; status?: string } }) => {
        const seq = {
          id: `seq_${createdSequences.length + 1}`,
          accountId: data.accountId,
          status: data.status ?? "proposed",
          name: data.name,
        };
        createdSequences.push(seq);
        return { ...seq, steps: [], account: { name: "Acme" } };
      },
    },
    funnelEvent: {
      create: async ({
        data,
      }: {
        data: { eventType: string; idempotencyKey: string; accountId: string };
      }) => {
        if (funnelEvents.some((e) => e.idempotencyKey === data.idempotencyKey)) {
          throw Object.assign(new Error("Dup"), { code: "P2002" });
        }
        funnelEvents.push(data);
        return { id: `fe_${funnelEvents.length}` };
      },
    },
    thread: {
      findFirst: async () => ({ id: "thr_1", botId: "bot_1" }),
      update: async () => ({ nextMessageSeq: threadMessages.length + 1 }),
    },
    message: {
      create: async ({
        data,
      }: {
        data: { threadId: string; blocks: Array<{ text?: string }>; clientNonce?: string | null };
      }) => {
        if (data.clientNonce && threadMessages.some((m) => m.clientNonce === data.clientNonce)) {
          throw Object.assign(new Error("Dup"), { code: "P2002" });
        }
        const entry = {
          threadId: data.threadId,
          text: data.blocks[0]?.text ?? "",
          clientNonce: data.clientNonce ?? null,
        };
        threadMessages.push(entry);
        return { id: `msg_${threadMessages.length}`, seq: threadMessages.length };
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(prisma),
  } as unknown as PrismaClient;

  return {
    prisma,
    bookings,
    funnelEvents,
    createdSequences,
    threadMessages,
    sentMessages,
    outboundSender,
    defaultCalendar: {
      slug: "demo-1234567890",
      name: "Demo 30 min",
      sendEmailReminders: true,
      sendWhatsappReminders: options?.sendWhatsappReminders ?? false,
    },
  };
}

describe("booking notifications & reconciler", () => {
  it("exits early without touching Prisma or sending reminders when explicitly disabled", async () => {
    const findMany = vi.fn();
    const result = await reconcileMeetingBookings({
      prisma: { meetingBooking: { findMany } } as unknown as PrismaClient,
      enabled: false,
    });
    expect(result).toEqual({
      reminders24hSent: 0,
      reminders1hSent: 0,
      noShowsMarked: 0,
      noShowDraftsCreated: 0,
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("skips confirmation email gracefully when workspace has no connected email sender", async () => {
    const fx = createReconcilerFixture({ hasEmailSender: false });
    const res = await sendBookingTransactionalNotification(
      { prisma: fx.prisma, outboundSender: fx.outboundSender, webOrigin: "https://app.example" },
      {
        kind: "confirmation",
        spaceId: "sp_1",
        hostUserId: "host-1",
        hostName: "Ana",
        spaceName: "Althius Studio",
        calendarSlug: "demo-1234567890",
        calendarName: "Demo 30 min",
        guestName: "Lucas",
        guestEmail: "lucas@acme.com",
        startsAt: new Date("2026-11-24T13:00:00.000Z"),
        timezone: "America/Sao_Paulo",
        manageToken: "tok_123456789012345678901234",
        sendEmail: true,
      },
    );
    expect(res).toEqual({ emailSent: false, whatsappSent: false });
    expect(fx.sentMessages).toHaveLength(0);
  });

  it("enforces sequence night block (07:00-22:00) on WhatsApp transactional notifications", () => {
    // 02:30 America/Sao_Paulo (05:30Z) -> blocked
    expect(
      isWithinWhatsappTransactionalHours(new Date("2026-11-24T05:30:00.000Z"), "America/Sao_Paulo"),
    ).toBe(false);
    // 14:00 America/Sao_Paulo (17:00Z) -> allowed
    expect(
      isWithinWhatsappTransactionalHours(new Date("2026-11-24T17:00:00.000Z"), "America/Sao_Paulo"),
    ).toBe(true);
  });

  it("sends 24h and 1h reminders once via connected email sender", async () => {
    const fx = createReconcilerFixture({ hasEmailSender: true });
    const now = new Date("2026-11-24T13:00:00.000Z");

    fx.bookings.push(
      {
        id: "bk_24h",
        spaceId: "sp_1",
        calendarId: "cal_1",
        hostUserId: "host-1",
        accountId: "acc_1",
        contactId: "ct_1",
        guestName: "Clara",
        guestEmail: "clara@acme.com",
        guestCompany: "Acme",
        guestPhone: null,
        // Starts in 20h, booked 48h earlier
        startsAt: new Date(now.getTime() + 20 * 3_600_000),
        endsAt: new Date(now.getTime() + 20.5 * 3_600_000),
        timezone: "America/Sao_Paulo",
        meetingUrl: "https://meet.google.com/xyz",
        status: "scheduled",
        manageToken: "tok_24h_12345678901234567890",
        reminder24hSentAt: null,
        reminder1hSentAt: null,
        noShowDetectedAt: null,
        createdAt: new Date(now.getTime() - 28 * 3_600_000),
        calendar: fx.defaultCalendar,
        space: { name: "Althius Studio" },
        hostUser: { name: "Ana" },
      },
      {
        id: "bk_1h",
        spaceId: "sp_1",
        calendarId: "cal_1",
        hostUserId: "host-1",
        accountId: "acc_2",
        contactId: "ct_2",
        guestName: "Pedro",
        guestEmail: "pedro@beta.com",
        guestCompany: "Beta",
        guestPhone: null,
        // Starts in 45m, booked 24h earlier
        startsAt: new Date(now.getTime() + 45 * 60_000),
        endsAt: new Date(now.getTime() + 75 * 60_000),
        timezone: "America/Sao_Paulo",
        meetingUrl: null,
        status: "scheduled",
        manageToken: "tok_1h_123456789012345678901",
        reminder24hSentAt: new Date(now.getTime() - 20 * 3_600_000),
        reminder1hSentAt: null,
        noShowDetectedAt: null,
        createdAt: new Date(now.getTime() - 24 * 3_600_000),
        calendar: fx.defaultCalendar,
        space: { name: "Althius Studio" },
        hostUser: { name: "Ana" },
      },
    );

    const firstPass = await reconcileMeetingBookings(
      {
        prisma: fx.prisma,
        outboundSender: fx.outboundSender,
        webOrigin: "https://app.example",
      },
      now,
    );
    expect(firstPass.reminders24hSent).toBe(1);
    expect(firstPass.reminders1hSent).toBe(1);
    expect(fx.sentMessages).toHaveLength(2);
    expect(fx.sentMessages[0]?.subject).toContain("24h");
    expect(fx.sentMessages[0]?.body).toContain("https://meet.google.com/xyz");
    expect(fx.sentMessages[1]?.subject).toContain("1h");

    // Second pass is idempotent -> 0 new reminders
    const secondPass = await reconcileMeetingBookings(
      {
        prisma: fx.prisma,
        outboundSender: fx.outboundSender,
        webOrigin: "https://app.example",
        enabled: true,
      },
      now,
    );
    expect(secondPass.reminders24hSent).toBe(0);
    expect(secondPass.reminders1hSent).toBe(0);
    expect(fx.sentMessages).toHaveLength(2);
  });

  it("marks overdue meetings as no_show, emits meeting_no_show, and lands a proposed reschedule draft in Approvals without auto-sending", async () => {
    const fx = createReconcilerFixture({ hasEmailSender: true, hasActiveNoShowRoutine: false });
    const now = new Date("2026-11-24T15:00:00.000Z");
    const onAccountChange = vi.fn(async () => undefined);

    fx.bookings.push({
      id: "bk_overdue",
      spaceId: "sp_1",
      calendarId: "cal_1",
      hostUserId: "host-1",
      accountId: "acc_1",
      contactId: "ct-1",
      guestName: "Rafael",
      guestEmail: "rafael@acme.com",
      guestCompany: "Acme Indústria",
      guestPhone: null,
      // Ended 30 minutes ago (past 15m grace period)
      startsAt: new Date(now.getTime() - 60 * 60_000),
      endsAt: new Date(now.getTime() - 30 * 60_000),
      timezone: "America/Sao_Paulo",
      meetingUrl: null,
      status: "scheduled",
      manageToken: "tok_ns_123456789012345678901",
      reminder24hSentAt: new Date(now.getTime() - 24 * 3_600_000),
      reminder1hSentAt: new Date(now.getTime() - 2 * 3_600_000),
      noShowDetectedAt: null,
      createdAt: new Date(now.getTime() - 48 * 3_600_000),
      calendar: fx.defaultCalendar,
      space: { name: "Althius Studio" },
      hostUser: { name: "Ana" },
    });

    const result = await reconcileMeetingBookings(
      {
        prisma: fx.prisma,
        outboundSender: fx.outboundSender,
        webOrigin: "https://app.example",
        onAccountChange,
        enabled: true,
      },
      now,
    );

    expect(result.noShowsMarked).toBe(1);
    expect(result.noShowDraftsCreated).toBe(1);
    expect(fx.bookings[0]?.status).toBe("no_show");
    expect(fx.funnelEvents).toMatchObject([
      {
        eventType: "meeting_no_show",
        idempotencyKey: "meeting_no_show:bk_overdue",
        accountId: "acc_1",
      },
    ]);
    // Must land as proposed draft in Approvals, NEVER auto-sent to prospect!
    expect(fx.createdSequences).toHaveLength(1);
    expect(fx.createdSequences[0]?.status).toBe("proposed");
    expect(fx.sentMessages).toHaveLength(0);
    expect(fx.threadMessages).toHaveLength(1);
    expect(fx.threadMessages[0]?.text).toContain("Aprovações");
    expect(onAccountChange).toHaveBeenCalledWith("sp_1");
  });

  it("delegates no-show follow-up draft to active Layer 1 funnel trigger routine when one exists", async () => {
    const fx = createReconcilerFixture({ hasEmailSender: true, hasActiveNoShowRoutine: true });
    const now = new Date("2026-11-24T15:00:00.000Z");

    fx.bookings.push({
      id: "bk_overdue_2",
      spaceId: "sp_1",
      calendarId: "cal_1",
      hostUserId: "host-1",
      accountId: "acc_2",
      contactId: "ct-1",
      guestName: "Sofia",
      guestEmail: "sofia@delta.com",
      guestCompany: "Delta",
      guestPhone: null,
      startsAt: new Date(now.getTime() - 60 * 60_000),
      endsAt: new Date(now.getTime() - 30 * 60_000),
      timezone: "America/Sao_Paulo",
      meetingUrl: null,
      status: "scheduled",
      manageToken: "tok_ns2_12345678901234567890",
      reminder24hSentAt: null,
      reminder1hSentAt: null,
      noShowDetectedAt: null,
      createdAt: new Date(now.getTime() - 48 * 3_600_000),
      calendar: fx.defaultCalendar,
      space: { name: "Althius Studio" },
      hostUser: { name: "Ana" },
    });

    const result = await reconcileMeetingBookings({ prisma: fx.prisma, enabled: true }, now);
    expect(result.noShowsMarked).toBe(1);
    expect(result.noShowDraftsCreated).toBe(0);
    expect(fx.funnelEvents).toHaveLength(1);
    expect(fx.funnelEvents[0]?.eventType).toBe("meeting_no_show");
    expect(fx.createdSequences).toHaveLength(0);
  });
});
