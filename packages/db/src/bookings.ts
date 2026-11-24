import { randomBytes } from "node:crypto";
import type {
  AccountStage,
  BookingCalendar,
  BookingStatus,
  CreateBookingCalendarInput,
  CreateInternalBookingInput,
  CreatePublicBookingInput,
  ExternalCalendarProvider,
  ListBookingsInput,
  MeetingBooking,
  PublicBookingDetail,
  UpdateBookingCalendarInput,
} from "@althius/contracts";
import {
  BOOKING_STATUSES,
  bookingManagePath,
  bookingPublicPath,
  EXTERNAL_CALENDAR_PROVIDERS,
  formatBookingDateTime,
  generateBookingSlug,
  hasHostConflict,
  isLegalCalendarSlot,
  isUsableAddress,
  pickRoundRobinHost,
  resolveCompanyFromBookingInput,
  shouldAdvanceStageOnBooking,
} from "@althius/contracts";
import { addContactToAccount, createAccount } from "./accounts.js";
import { createInteraction } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";
import { findContactAddress, saveHandle } from "./contact-handles.js";
import { emitFunnelEvent } from "./funnel-events.js";

const DEFAULT_BOOKING_LIST_LIMIT = 100;
const MAX_BOOKING_LIST_LIMIT = 200;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

function coerceBookingStatus(value: string): BookingStatus {
  return (BOOKING_STATUSES as readonly string[]).includes(value)
    ? (value as BookingStatus)
    : "scheduled";
}

function coerceAccountStage(value: string): AccountStage {
  const known: readonly string[] = [
    "discovery",
    "hot",
    "fit",
    "reaching_out",
    "replied",
    "meeting",
    "no_show",
    "in_crm",
    "discarded",
  ];
  return known.includes(value) ? (value as AccountStage) : "discovery";
}

export function generateManageToken(): string {
  return randomBytes(24).toString("base64url");
}

function buildMeetingInteractionNote(input: {
  calendarName: string;
  startsAt: Date;
  timezone: string;
  hostName: string;
  meetingUrl?: string | null;
  notes?: string | null;
  statusTag?: string | null;
}): string {
  const when = formatBookingDateTime(input.startsAt, input.timezone, "pt-BR");
  const lines = [
    `${input.statusTag ? `[${input.statusTag}] ` : ""}${input.calendarName} · ${when} (${input.timezone})`,
    `Anfitrião: ${input.hostName}`,
    input.meetingUrl ? `Link da reunião: ${input.meetingUrl}` : null,
    input.notes?.trim() ? `Observações do convidado: ${input.notes.trim()}` : null,
  ].filter(Boolean);
  return lines.join("\n").slice(0, 1000);
}

async function resolveHostNames(
  prisma: Pick<PrismaClient, "user">,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

type CalendarRow = {
  id: string;
  spaceId: string;
  name: string;
  description: string | null;
  slug: string;
  active: boolean;
  durationMinutes: number;
  bufferMinutes: number;
  timezone: string;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  availableDays: number[];
  windowStart: string;
  windowEnd: string;
  skipBrazilHolidays: boolean;
  meetingUrl: string | null;
  hostUserIds: string[];
  roundRobinCursor: number;
  sendEmailReminders: boolean;
  sendWhatsappReminders: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export function toBookingCalendarDto(
  row: CalendarRow,
  hostNames: ReadonlyMap<string, string>,
): BookingCalendar {
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    description: row.description,
    slug: row.slug,
    active: row.active,
    durationMinutes: row.durationMinutes,
    bufferMinutes: row.bufferMinutes,
    timezone: row.timezone,
    minNoticeMinutes: row.minNoticeMinutes,
    maxAdvanceDays: row.maxAdvanceDays,
    availableDays: [...row.availableDays],
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    skipBrazilHolidays: row.skipBrazilHolidays,
    meetingUrl: row.meetingUrl,
    hostUserIds: [...row.hostUserIds],
    hosts: row.hostUserIds.map((userId) => ({
      userId,
      name: hostNames.get(userId) ?? "Anfitrião",
    })),
    roundRobinCursor: row.roundRobinCursor,
    sendEmailReminders: row.sendEmailReminders,
    sendWhatsappReminders: row.sendWhatsappReminders,
    publicPath: bookingPublicPath(row.slug),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function coerceExternalProvider(value: string | null | undefined): ExternalCalendarProvider | null {
  if (!value) return null;
  if (value === "outlookcalendar") return "outlook";
  return (EXTERNAL_CALENDAR_PROVIDERS as readonly string[]).includes(value)
    ? (value as ExternalCalendarProvider)
    : null;
}

type BookingRowWithRelations = {
  id: string;
  spaceId: string;
  calendarId: string;
  hostUserId: string;
  accountId: string | null;
  contactId: string | null;
  interactionId: string | null;
  title?: string | null;
  guestName: string;
  guestEmail: string;
  guestCompany: string;
  guestPhone: string | null;
  notes: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  meetingUrl: string | null;
  externalEventId?: string | null;
  externalProvider?: string | null;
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
  calendar: { name: string; slug: string };
  hostUser: { name: string };
  account: { name: string } | null;
  contact: { name: string } | null;
};

export function toMeetingBookingDto(row: BookingRowWithRelations): MeetingBooking {
  return {
    id: row.id,
    spaceId: row.spaceId,
    calendarId: row.calendarId,
    calendarName: row.calendar.name,
    calendarSlug: row.calendar.slug,
    title: row.title ?? null,
    hostUserId: row.hostUserId,
    hostName: row.hostUser.name,
    accountId: row.accountId,
    accountName: row.account?.name ?? null,
    contactId: row.contactId,
    contactName: row.contact?.name ?? null,
    interactionId: row.interactionId,
    guestName: row.guestName,
    guestEmail: row.guestEmail,
    guestCompany: row.guestCompany,
    guestPhone: row.guestPhone,
    notes: row.notes,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timezone: row.timezone,
    meetingUrl: row.meetingUrl,
    externalEventId: row.externalEventId ?? null,
    externalProvider: coerceExternalProvider(row.externalProvider),
    status: coerceBookingStatus(row.status),
    cancelReason: row.cancelReason,
    confirmationSentAt: row.confirmationSentAt ? row.confirmationSentAt.toISOString() : null,
    reminder24hSentAt: row.reminder24hSentAt ? row.reminder24hSentAt.toISOString() : null,
    reminder1hSentAt: row.reminder1hSentAt ? row.reminder1hSentAt.toISOString() : null,
    noShowDetectedAt: row.noShowDetectedAt ? row.noShowDetectedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toPublicBookingDetail(
  row: BookingRowWithRelations & { space: { name: string } },
  includeManageToken = false,
): PublicBookingDetail {
  return {
    id: row.id,
    status: coerceBookingStatus(row.status),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timezone: row.timezone,
    calendarSlug: row.calendar.slug,
    calendarName: row.calendar.name,
    spaceName: row.space.name,
    hostName: row.hostUser.name,
    meetingUrl: row.meetingUrl,
    guestName: row.guestName,
    guestEmail: row.guestEmail,
    guestCompany: row.guestCompany,
    guestPhone: row.guestPhone,
    notes: row.notes,
    cancelReason: row.cancelReason,
    ...(includeManageToken
      ? {
          manageToken: row.manageToken,
          managePath: bookingManagePath(row.calendar.slug, row.manageToken),
        }
      : {}),
  };
}

async function validateSpaceHostIds(
  prisma: Pick<PrismaClient, "spaceMember">,
  spaceId: string,
  requestedIds: readonly string[],
): Promise<string[]> {
  const deduped = [...new Set(requestedIds.filter(Boolean))];
  if (deduped.length === 0) return [];
  const members = await prisma.spaceMember.findMany({
    where: { spaceId, userId: { in: deduped } },
    select: { userId: true },
  });
  const allowed = new Set(members.map((m) => m.userId));
  // Preserve the caller's chosen round-robin order while filtering strictly to space members.
  return deduped.filter((id) => allowed.has(id));
}

export async function listBookingCalendars(
  prisma: Pick<PrismaClient, "bookingCalendar" | "user">,
  spaceId: string,
): Promise<BookingCalendar[]> {
  const rows = await prisma.bookingCalendar.findMany({
    where: { spaceId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const hostNames = await resolveHostNames(
    prisma,
    rows.flatMap((row) => row.hostUserIds),
  );
  return rows.map((row) => toBookingCalendarDto(row, hostNames));
}

export async function createBookingCalendar(
  prisma: Pick<PrismaClient, "bookingCalendar" | "spaceMember" | "user">,
  spaceId: string,
  creatorUserId: string,
  input: CreateBookingCalendarInput,
): Promise<{ ok: true; value: BookingCalendar } | { ok: false; error: string }> {
  const requestedHosts = input.hostUserIds?.length ? input.hostUserIds : [creatorUserId];
  const validHosts = await validateSpaceHostIds(prisma, spaceId, requestedHosts);
  if (validHosts.length === 0) {
    return { ok: false, error: "Escolha ao menos um membro do espaço como anfitrião." };
  }

  const slug = input.slug ?? generateBookingSlug(input.name, randomBytes(6).toString("hex"));
  try {
    const created = await prisma.bookingCalendar.create({
      data: {
        spaceId,
        name: input.name,
        description: input.description ?? null,
        slug,
        active: input.active,
        durationMinutes: input.durationMinutes,
        bufferMinutes: input.bufferMinutes,
        timezone: input.timezone,
        minNoticeMinutes: input.minNoticeMinutes,
        maxAdvanceDays: input.maxAdvanceDays,
        availableDays: input.availableDays,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        skipBrazilHolidays: input.skipBrazilHolidays,
        meetingUrl: input.meetingUrl ?? null,
        hostUserIds: validHosts,
        sendEmailReminders: input.sendEmailReminders,
        sendWhatsappReminders: input.sendWhatsappReminders,
        createdByUserId: creatorUserId,
      },
    });
    const hostNames = await resolveHostNames(prisma, created.hostUserIds);
    return { ok: true, value: toBookingCalendarDto(created, hostNames) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: "Este link (slug) já está em uso. Escolha outro." };
    }
    throw error;
  }
}

export async function updateBookingCalendar(
  prisma: Pick<PrismaClient, "bookingCalendar" | "spaceMember" | "user">,
  spaceId: string,
  input: UpdateBookingCalendarInput,
): Promise<{ ok: true; value: BookingCalendar } | { ok: false; error: string }> {
  const existing = await prisma.bookingCalendar.findFirst({
    where: { id: input.id, spaceId },
  });
  if (!existing) return { ok: false, error: "Calendário não encontrado." };

  const nextStart = input.windowStart ?? existing.windowStart;
  const nextEnd = input.windowEnd ?? existing.windowEnd;
  if (nextStart >= nextEnd) {
    return { ok: false, error: "O horário de término deve ser após o horário de início." };
  }

  let validHosts: string[] | undefined;
  if (input.hostUserIds !== undefined) {
    validHosts = await validateSpaceHostIds(prisma, spaceId, input.hostUserIds);
    if (validHosts.length === 0) {
      return { ok: false, error: "Escolha ao menos um membro do espaço como anfitrião." };
    }
  }

  try {
    const updated = await prisma.bookingCalendar.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.bufferMinutes !== undefined ? { bufferMinutes: input.bufferMinutes } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.minNoticeMinutes !== undefined
          ? { minNoticeMinutes: input.minNoticeMinutes }
          : {}),
        ...(input.maxAdvanceDays !== undefined ? { maxAdvanceDays: input.maxAdvanceDays } : {}),
        ...(input.availableDays !== undefined ? { availableDays: input.availableDays } : {}),
        ...(input.windowStart !== undefined ? { windowStart: input.windowStart } : {}),
        ...(input.windowEnd !== undefined ? { windowEnd: input.windowEnd } : {}),
        ...(input.skipBrazilHolidays !== undefined
          ? { skipBrazilHolidays: input.skipBrazilHolidays }
          : {}),
        ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl } : {}),
        ...(validHosts !== undefined ? { hostUserIds: validHosts } : {}),
        ...(input.sendEmailReminders !== undefined
          ? { sendEmailReminders: input.sendEmailReminders }
          : {}),
        ...(input.sendWhatsappReminders !== undefined
          ? { sendWhatsappReminders: input.sendWhatsappReminders }
          : {}),
      },
    });
    const hostNames = await resolveHostNames(prisma, updated.hostUserIds);
    return { ok: true, value: toBookingCalendarDto(updated, hostNames) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: "Este link (slug) já está em uso. Escolha outro." };
    }
    throw error;
  }
}

export async function deleteBookingCalendar(
  prisma: Pick<PrismaClient, "bookingCalendar">,
  spaceId: string,
  id: string,
): Promise<{ deleted: boolean }> {
  const result = await prisma.bookingCalendar.deleteMany({
    where: { id, spaceId },
  });
  return { deleted: result.count > 0 };
}

const bookingInclude = {
  calendar: { select: { name: true, slug: true } },
  hostUser: { select: { name: true } },
  account: { select: { name: true } },
  contact: { select: { name: true } },
} as const;

export async function listMeetingBookings(
  prisma: Pick<PrismaClient, "meetingBooking">,
  spaceId: string,
  filter: ListBookingsInput = {},
): Promise<MeetingBooking[]> {
  const take = Math.min(filter.limit ?? DEFAULT_BOOKING_LIST_LIMIT, MAX_BOOKING_LIST_LIMIT);
  const rows = await prisma.meetingBooking.findMany({
    where: {
      spaceId,
      ...(filter.calendarId ? { calendarId: filter.calendarId } : {}),
      ...(filter.accountId ? { accountId: filter.accountId } : {}),
      ...(filter.hostUserId ? { hostUserId: filter.hostUserId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.from || filter.to
        ? {
            startsAt: {
              ...(filter.from ? { gte: new Date(filter.from) } : {}),
              ...(filter.to ? { lte: new Date(filter.to) } : {}),
            },
          }
        : {}),
    },
    include: bookingInclude,
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take,
  });
  return rows.map((row) => toMeetingBookingDto(row as unknown as BookingRowWithRelations));
}

export async function getActiveBookingCalendarBySlug(
  prisma: Pick<PrismaClient, "bookingCalendar">,
  slug: string,
) {
  return prisma.bookingCalendar.findFirst({
    where: { slug, active: true },
    include: { space: { select: { name: true } } },
  });
}

export async function listScheduledBookingsForHosts(
  prisma: Pick<PrismaClient, "meetingBooking">,
  spaceId: string,
  hostUserIds: readonly string[],
  rangeStart: Date,
  rangeEnd: Date,
) {
  if (hostUserIds.length === 0) return [];
  return prisma.meetingBooking.findMany({
    where: {
      spaceId,
      hostUserId: { in: [...hostUserIds] },
      status: "scheduled",
      startsAt: { lt: rangeEnd },
      endsAt: { gt: rangeStart },
    },
    select: { id: true, hostUserId: true, startsAt: true, endsAt: true },
  });
}

async function lockHostsInTransaction(tx: Partial<PrismaClient>, hostUserIds: readonly string[]) {
  if (typeof tx.$executeRawUnsafe !== "function") return;
  const sorted = [...new Set(hostUserIds)].sort();
  for (const hostId of sorted) {
    await tx.$executeRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      `booking_host:${hostId}`,
    );
  }
}

async function resolveOrCreateAccountForBooking(
  tx: PrismaClient,
  input: {
    spaceId: string;
    guestEmail: string;
    companyName: string;
    corporateDomain: string | null;
    hostUserId: string;
    now: Date;
  },
): Promise<{
  accountId: string;
  accountName: string;
  previousStage: AccountStage;
  currentStage: AccountStage;
  stageAdvanced: boolean;
  stagePreservedReason: "discarded" | "in_crm" | null;
}> {
  const email = input.guestEmail.trim().toLowerCase();

  // 1. Check if a known contact in this space already has this email (primary or handle).
  let existingAccount: { id: string; name: string; stage: string } | null = null;
  if (typeof tx.targetContact?.findFirst === "function") {
    const contactMatch = await tx.targetContact.findFirst({
      where: {
        spaceId: input.spaceId,
        account: { archivedAt: null },
        OR: [{ email }, { handles: { some: { kind: "email", value: email } } }],
      },
      select: {
        account: { select: { id: true, name: true, stage: true } },
      },
    });
    if (contactMatch?.account) {
      existingAccount = contactMatch.account;
    }
  }

  // 2. Otherwise locate by domain / normalized company name, or create a fresh TargetAccount in stage `meeting`.
  let isNewAccount = false;
  if (!existingAccount) {
    const before = await tx.targetAccount.findFirst({
      where: {
        spaceId: input.spaceId,
        archivedAt: null,
        OR: [
          ...(input.corporateDomain ? [{ domain: input.corporateDomain }] : []),
          { name: { equals: input.companyName, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, stage: true },
    });
    if (before) {
      existingAccount = before;
    } else {
      const created = await createAccount(
        tx,
        input.spaceId,
        {
          name: input.companyName,
          ...(input.corporateDomain ? { domain: input.corporateDomain } : {}),
          stage: "meeting",
          assignedUserId: input.hostUserId,
        },
        { createdByUserId: input.hostUserId, assignedUserId: input.hostUserId },
      );
      if (!created.ok) {
        throw new Error(created.error);
      }
      existingAccount = {
        id: created.value.id,
        name: created.value.name,
        stage: created.value.stage,
      };
      // If `createAccount` matched a normalized-name variant, check whether it was newly created in `meeting`.
      isNewAccount = created.value.createdAt.getTime() >= input.now.getTime() - 2_000;
    }
  }

  const previousStage = coerceAccountStage(existingAccount.stage);
  let currentStage: AccountStage = previousStage;
  let stageAdvanced = false;
  let stagePreservedReason: "discarded" | "in_crm" | null = null;

  if (!isNewAccount && shouldAdvanceStageOnBooking(previousStage)) {
    await tx.targetAccount.updateMany({
      where: { id: existingAccount.id, spaceId: input.spaceId },
      data: { stage: "meeting" },
    });
    currentStage = "meeting";
    stageAdvanced = true;
    await emitFunnelEvent(tx, {
      spaceId: input.spaceId,
      accountId: existingAccount.id,
      eventType: "account_stage_changed",
      factId: `${existingAccount.id}:${previousStage}->meeting:${input.now.toISOString()}`,
      payload: { fromStage: previousStage, toStage: "meeting" },
      occurredAt: input.now.toISOString(),
    });
  } else if (previousStage === "discarded" || previousStage === "in_crm") {
    stagePreservedReason = previousStage;
  }

  return {
    accountId: existingAccount.id,
    accountName: existingAccount.name,
    previousStage,
    currentStage,
    stageAdvanced,
    stagePreservedReason,
  };
}

export type CreateBookingOutcome =
  | {
      ok: true;
      booking: PublicBookingDetail;
      spaceId: string;
      calendarId: string;
      hostUserId: string;
      accountId: string;
      accountName: string;
      accountStage: AccountStage;
      stageAdvanced: boolean;
      stagePreservedReason: "discarded" | "in_crm" | null;
      contactId: string;
      interactionId: string;
      sendEmailReminders: boolean;
      sendWhatsappReminders: boolean;
      manageToken: string;
    }
  | {
      ok: false;
      code: "not_found" | "slot_unavailable" | "invalid_slot" | "company_required";
      error: string;
    };

/**
 * Atomically books a slot on an active public booking calendar:
 * - Acquires sorted host advisory locks inside a transaction
 * - Checks host conflicts (including buffer) and assigns the next fair round-robin host
 * - Creates or matches `TargetAccount` + `TargetContact` (+ email/phone handles)
 * - Advances pre-meeting funnel stage to `meeting` (never modifying `discarded` or `in_crm`)
 * - Records a `meeting` `TargetInteraction` (origin `"booking"`) and stops active outbound sequences
 * - Persists `MeetingBooking` and emits canonical `meeting_booked` funnel event (idempotent per booking)
 */
export async function createPublicBookingAtomic(
  prisma: PrismaClient,
  slug: string,
  input: CreatePublicBookingInput,
  now: Date = new Date(),
): Promise<CreateBookingOutcome> {
  const companyResolved = resolveCompanyFromBookingInput({
    guestCompany: input.guestCompany,
    guestEmail: input.guestEmail,
  });
  if (!companyResolved.ok) {
    return { ok: false, code: "company_required", error: companyResolved.error };
  }

  const startsAt = new Date(input.startsAt);
  if (!Number.isFinite(startsAt.getTime())) {
    return { ok: false, code: "invalid_slot", error: "Horário inválido." };
  }

  try {
    return await prisma.$transaction(async (txClient) => {
      const tx = txClient as PrismaClient;
      const calendar = await tx.bookingCalendar.findFirst({
        where: { slug, active: true },
        include: { space: { select: { name: true } } },
      });
      if (!calendar || calendar.hostUserIds.length === 0) {
        return { ok: false, code: "not_found", error: "Calendário não encontrado." };
      }

      await lockHostsInTransaction(tx, calendar.hostUserIds);

      if (!isLegalCalendarSlot({ calendar, startsAt, now })) {
        return {
          ok: false,
          code: "invalid_slot",
          error: "Este horário não está disponível neste calendário.",
        };
      }

      const endsAt = new Date(startsAt.getTime() + calendar.durationMinutes * 60_000);
      const bufferMs = calendar.bufferMinutes * 60_000;
      const windowStart = new Date(startsAt.getTime() - bufferMs);
      const windowEnd = new Date(endsAt.getTime() + bufferMs);

      const overlapping = await listScheduledBookingsForHosts(
        tx,
        calendar.spaceId,
        calendar.hostUserIds,
        windowStart,
        windowEnd,
      );

      const busyHosts = new Set<string>();
      for (const hostId of calendar.hostUserIds) {
        if (
          hasHostConflict({
            existingBookings: overlapping,
            hostUserId: hostId,
            startsAt,
            endsAt,
            bufferMinutes: calendar.bufferMinutes,
          })
        ) {
          busyHosts.add(hostId);
        }
      }

      const picked = pickRoundRobinHost({
        hostUserIds: calendar.hostUserIds,
        roundRobinCursor: calendar.roundRobinCursor,
        busyHostIds: busyHosts,
      });
      if (!picked) {
        return {
          ok: false,
          code: "slot_unavailable",
          error: "Este horário acabou de ser ocupado. Escolha outro horário.",
        };
      }

      const hostUser = await tx.user.findFirst({
        where: { id: picked.hostUserId },
        select: { name: true },
      });
      const hostName = hostUser?.name ?? "Anfitrião";

      const accountResult = await resolveOrCreateAccountForBooking(tx, {
        spaceId: calendar.spaceId,
        guestEmail: input.guestEmail,
        companyName: companyResolved.companyName,
        corporateDomain: companyResolved.corporateDomain,
        hostUserId: picked.hostUserId,
        now,
      });

      const normalizedEmail = input.guestEmail.trim().toLowerCase();
      const cleanedPhone = input.guestPhone?.trim() || undefined;
      const contact = await addContactToAccount(tx, {
        spaceId: calendar.spaceId,
        accountId: accountResult.accountId,
        name: input.guestName.trim(),
        email: normalizedEmail,
        ...(cleanedPhone ? { phone: cleanedPhone } : {}),
        createdByUserId: picked.hostUserId,
      });

      // Keep alternate email/phone as handles if the existing contact already had different primaries.
      if (typeof tx.targetContactHandle?.create === "function") {
        const currentHandlesCount = contact.handles?.length ?? 0;
        let nextPos = currentHandlesCount;
        if (
          isUsableAddress("email", normalizedEmail) &&
          !findContactAddress(contact, "email", normalizedEmail)
        ) {
          await saveHandle(
            tx,
            calendar.spaceId,
            contact.id,
            "email",
            normalizedEmail,
            "Agendamento",
            nextPos,
          );
          nextPos += 1;
        }
        if (
          cleanedPhone &&
          isUsableAddress("phone", cleanedPhone) &&
          !findContactAddress(contact, "phone", cleanedPhone)
        ) {
          await saveHandle(
            tx,
            calendar.spaceId,
            contact.id,
            "phone",
            cleanedPhone,
            "Agendamento",
            nextPos,
          );
        }
      }

      const interactionNote = buildMeetingInteractionNote({
        calendarName: calendar.name,
        startsAt,
        timezone: calendar.timezone,
        hostName,
        meetingUrl: calendar.meetingUrl,
        notes: input.notes,
      });
      const interactionResult = await createInteraction(
        tx,
        calendar.spaceId,
        {
          accountId: accountResult.accountId,
          contactId: contact.id,
          kind: "meeting",
          occurredAt: startsAt.toISOString(),
          note: interactionNote,
        },
        {
          createdByUserId: picked.hostUserId,
          origin: "booking",
          trustAddress: true,
        },
      );
      if (!interactionResult.ok) {
        throw new Error(interactionResult.error);
      }

      const manageToken = generateManageToken();
      const createdBooking = await tx.meetingBooking.create({
        data: {
          spaceId: calendar.spaceId,
          calendarId: calendar.id,
          hostUserId: picked.hostUserId,
          accountId: accountResult.accountId,
          contactId: contact.id,
          interactionId: interactionResult.value.id,
          guestName: input.guestName.trim(),
          guestEmail: normalizedEmail,
          guestCompany: companyResolved.companyName,
          guestPhone: cleanedPhone ?? null,
          notes: input.notes?.trim() || null,
          startsAt,
          endsAt,
          timezone: calendar.timezone,
          meetingUrl: calendar.meetingUrl,
          status: "scheduled",
          manageToken,
        },
        include: {
          ...bookingInclude,
          space: { select: { name: true } },
        },
      });

      await tx.bookingCalendar.update({
        where: { id: calendar.id },
        data: { roundRobinCursor: picked.nextCursor },
      });

      await emitFunnelEvent(tx, {
        spaceId: calendar.spaceId,
        accountId: accountResult.accountId,
        eventType: "meeting_booked",
        factId: createdBooking.id,
        payload: {
          bookingId: createdBooking.id,
          contactId: contact.id,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          title: calendar.name,
          calendarProvider: "althius",
        },
        occurredAt: now.toISOString(),
      });

      return {
        ok: true,
        booking: toPublicBookingDetail(
          createdBooking as unknown as BookingRowWithRelations & { space: { name: string } },
          true,
        ),
        spaceId: calendar.spaceId,
        calendarId: calendar.id,
        hostUserId: picked.hostUserId,
        accountId: accountResult.accountId,
        accountName: accountResult.accountName,
        accountStage: accountResult.currentStage,
        stageAdvanced: accountResult.stageAdvanced,
        stagePreservedReason: accountResult.stagePreservedReason,
        contactId: contact.id,
        interactionId: interactionResult.value.id,
        sendEmailReminders: calendar.sendEmailReminders,
        sendWhatsappReminders: calendar.sendWhatsappReminders,
        manageToken,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        code: "slot_unavailable",
        error: "Este horário acabou de ser ocupado. Escolha outro horário.",
      };
    }
    throw error;
  }
}

export async function getBookingByManageToken(
  prisma: Pick<PrismaClient, "meetingBooking">,
  slug: string,
  manageToken: string,
) {
  const row = await prisma.meetingBooking.findFirst({
    where: { manageToken, calendar: { slug } },
    include: {
      ...bookingInclude,
      space: { select: { name: true } },
      calendar: true,
    },
  });
  return row;
}

export async function cancelBookingByToken(
  prisma: PrismaClient,
  slug: string,
  manageToken: string,
  reason?: string,
  now: Date = new Date(),
): Promise<
  | {
      ok: true;
      alreadyCancelled: boolean;
      booking: PublicBookingDetail;
      spaceId: string;
      hostUserId: string;
      accountId: string | null;
      sendEmailReminders: boolean;
      externalEventId: string | null;
      externalProvider: ExternalCalendarProvider | null;
    }
  | { ok: false; code: "not_found" | "cannot_cancel"; error: string }
> {
  const existing = await getBookingByManageToken(prisma, slug, manageToken);
  if (!existing) {
    return { ok: false, code: "not_found", error: "Agendamento não encontrado." };
  }
  if (existing.status === "cancelled") {
    return {
      ok: true,
      alreadyCancelled: true,
      booking: toPublicBookingDetail(
        existing as unknown as BookingRowWithRelations & { space: { name: string } },
        true,
      ),
      spaceId: existing.spaceId,
      hostUserId: existing.hostUserId,
      accountId: existing.accountId,
      sendEmailReminders: existing.calendar.sendEmailReminders,
      externalEventId: existing.externalEventId ?? null,
      externalProvider: coerceExternalProvider(existing.externalProvider),
    };
  }
  if (existing.status !== "scheduled") {
    return {
      ok: false,
      code: "cannot_cancel",
      error: "Esta reunião já foi concluída e não pode ser cancelada.",
    };
  }

  const trimmedReason = reason?.trim() || null;
  const updated = await prisma.meetingBooking.update({
    where: { id: existing.id },
    data: {
      status: "cancelled",
      cancelledAt: now,
      cancelReason: trimmedReason,
    },
    include: {
      ...bookingInclude,
      space: { select: { name: true } },
    },
  });

  if (existing.interactionId && typeof prisma.targetInteraction?.updateMany === "function") {
    const cancelNote = buildMeetingInteractionNote({
      calendarName: existing.calendar.name,
      startsAt: existing.startsAt,
      timezone: existing.timezone,
      hostName: existing.hostUser.name,
      meetingUrl: existing.meetingUrl,
      notes: trimmedReason ? `Motivo do cancelamento: ${trimmedReason}` : existing.notes,
      statusTag: "Cancelada pelo convidado",
    });
    await prisma.targetInteraction.updateMany({
      where: { id: existing.interactionId, spaceId: existing.spaceId },
      data: { note: cancelNote },
    });
  }

  if (existing.accountId) {
    await emitFunnelEvent(prisma, {
      spaceId: existing.spaceId,
      accountId: existing.accountId,
      eventType: "meeting_cancelled",
      factId: existing.id,
      payload: {
        bookingId: existing.id,
        contactId: existing.contactId,
        startsAt: existing.startsAt.toISOString(),
        reason: trimmedReason,
      },
      occurredAt: now.toISOString(),
    });
  }

  return {
    ok: true,
    alreadyCancelled: false,
    booking: toPublicBookingDetail(
      updated as unknown as BookingRowWithRelations & { space: { name: string } },
      true,
    ),
    spaceId: existing.spaceId,
    hostUserId: existing.hostUserId,
    accountId: existing.accountId,
    sendEmailReminders: existing.calendar.sendEmailReminders,
    externalEventId: existing.externalEventId ?? null,
    externalProvider: coerceExternalProvider(existing.externalProvider),
  };
}

export async function rescheduleBookingByToken(
  prisma: PrismaClient,
  slug: string,
  manageToken: string,
  nextStartsAtIso: string,
  now: Date = new Date(),
): Promise<
  | {
      ok: true;
      booking: PublicBookingDetail;
      previousStartsAt: string;
      spaceId: string;
      hostUserId: string;
      accountId: string | null;
      sendEmailReminders: boolean;
      sendWhatsappReminders: boolean;
      manageToken: string;
      externalEventId: string | null;
      externalProvider: ExternalCalendarProvider | null;
    }
  | {
      ok: false;
      code: "not_found" | "cannot_reschedule" | "invalid_slot" | "slot_unavailable";
      error: string;
    }
> {
  const nextStartsAt = new Date(nextStartsAtIso);
  if (!Number.isFinite(nextStartsAt.getTime())) {
    return { ok: false, code: "invalid_slot", error: "Horário inválido." };
  }

  try {
    return await prisma.$transaction(async (txClient) => {
      const tx = txClient as PrismaClient;
      const existing = await tx.meetingBooking.findFirst({
        where: { manageToken, calendar: { slug } },
        include: {
          ...bookingInclude,
          space: { select: { name: true } },
          calendar: true,
        },
      });
      if (!existing) {
        return { ok: false, code: "not_found", error: "Agendamento não encontrado." };
      }
      if (existing.status !== "scheduled") {
        return {
          ok: false,
          code: "cannot_reschedule",
          error: "Apenas reuniões agendadas podem ser remarcadas.",
        };
      }
      const calendar = existing.calendar;
      if (!calendar.active || calendar.hostUserIds.length === 0) {
        return {
          ok: false,
          code: "cannot_reschedule",
          error: "Este calendário não está aceitando remarcações no momento.",
        };
      }

      await lockHostsInTransaction(tx, calendar.hostUserIds);

      if (!isLegalCalendarSlot({ calendar, startsAt: nextStartsAt, now })) {
        return {
          ok: false,
          code: "invalid_slot",
          error: "Este horário não está disponível neste calendário.",
        };
      }

      const nextEndsAt = new Date(nextStartsAt.getTime() + calendar.durationMinutes * 60_000);
      const bufferMs = calendar.bufferMinutes * 60_000;
      const overlapping = await listScheduledBookingsForHosts(
        tx,
        calendar.spaceId,
        calendar.hostUserIds,
        new Date(nextStartsAt.getTime() - bufferMs),
        new Date(nextEndsAt.getTime() + bufferMs),
      );

      const busyHosts = new Set<string>();
      for (const hostId of calendar.hostUserIds) {
        if (
          hasHostConflict({
            existingBookings: overlapping,
            hostUserId: hostId,
            startsAt: nextStartsAt,
            endsAt: nextEndsAt,
            bufferMinutes: calendar.bufferMinutes,
            excludeBookingId: existing.id,
          })
        ) {
          busyHosts.add(hostId);
        }
      }

      // Keep the same host when still configured and available; otherwise rotate fairly.
      let chosenHostId: string | null = null;
      let nextCursor = calendar.roundRobinCursor;
      if (
        calendar.hostUserIds.includes(existing.hostUserId) &&
        !busyHosts.has(existing.hostUserId)
      ) {
        chosenHostId = existing.hostUserId;
      } else {
        const picked = pickRoundRobinHost({
          hostUserIds: calendar.hostUserIds,
          roundRobinCursor: calendar.roundRobinCursor,
          busyHostIds: busyHosts,
        });
        if (picked) {
          chosenHostId = picked.hostUserId;
          nextCursor = picked.nextCursor;
        }
      }
      if (!chosenHostId) {
        return {
          ok: false,
          code: "slot_unavailable",
          error: "Este horário acabou de ser ocupado. Escolha outro horário.",
        };
      }

      const updated = await tx.meetingBooking.update({
        where: { id: existing.id },
        data: {
          hostUserId: chosenHostId,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          timezone: calendar.timezone,
          reminder24hSentAt: null,
          reminder1hSentAt: null,
        },
        include: {
          ...bookingInclude,
          space: { select: { name: true } },
        },
      });

      if (nextCursor !== calendar.roundRobinCursor) {
        await tx.bookingCalendar.update({
          where: { id: calendar.id },
          data: { roundRobinCursor: nextCursor },
        });
      }

      if (existing.interactionId && typeof tx.targetInteraction?.updateMany === "function") {
        const rescheduledNote = buildMeetingInteractionNote({
          calendarName: calendar.name,
          startsAt: nextStartsAt,
          timezone: calendar.timezone,
          hostName: updated.hostUser.name,
          meetingUrl: updated.meetingUrl,
          notes: updated.notes,
          statusTag: "Remarcada",
        });
        await tx.targetInteraction.updateMany({
          where: { id: existing.interactionId, spaceId: existing.spaceId },
          data: { occurredAt: nextStartsAt, note: rescheduledNote },
        });
      }

      return {
        ok: true,
        booking: toPublicBookingDetail(
          updated as unknown as BookingRowWithRelations & { space: { name: string } },
          true,
        ),
        previousStartsAt: existing.startsAt.toISOString(),
        spaceId: existing.spaceId,
        hostUserId: chosenHostId,
        accountId: existing.accountId,
        sendEmailReminders: calendar.sendEmailReminders,
        sendWhatsappReminders: calendar.sendWhatsappReminders,
        manageToken: existing.manageToken,
        externalEventId: existing.externalEventId ?? null,
        externalProvider: coerceExternalProvider(existing.externalProvider),
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        code: "slot_unavailable",
        error: "Este horário acabou de ser ocupado. Escolha outro horário.",
      };
    }
    throw error;
  }
}

export async function updateMeetingBookingStatus(
  prisma: PrismaClient,
  spaceId: string,
  input: { id: string; status: "done" | "no_show" | "cancelled"; reason?: string | undefined },
  now: Date = new Date(),
): Promise<
  | {
      ok: true;
      booking: MeetingBooking;
      previousStatus: BookingStatus;
      calendarSlug: string;
      sendEmailReminders: boolean;
      externalEventId: string | null;
      externalProvider: ExternalCalendarProvider | null;
    }
  | { ok: false; error: string }
> {
  const existing = await prisma.meetingBooking.findFirst({
    where: { id: input.id, spaceId },
    include: { ...bookingInclude, calendar: true },
  });
  if (!existing) return { ok: false, error: "Agendamento não encontrado." };

  const previousStatus = coerceBookingStatus(existing.status);
  const trimmedReason = input.reason?.trim() || null;

  const updated = await prisma.meetingBooking.update({
    where: { id: existing.id },
    data: {
      status: input.status,
      ...(input.status === "done" ? { completedAt: existing.completedAt ?? now } : {}),
      ...(input.status === "no_show" ? { noShowDetectedAt: existing.noShowDetectedAt ?? now } : {}),
      ...(input.status === "cancelled"
        ? { cancelledAt: existing.cancelledAt ?? now, cancelReason: trimmedReason }
        : {}),
    },
    include: bookingInclude,
  });

  if (existing.interactionId && typeof prisma.targetInteraction?.updateMany === "function") {
    const tag =
      input.status === "done"
        ? "Realizada"
        : input.status === "no_show"
          ? "Não compareceu"
          : "Cancelada";
    const note = buildMeetingInteractionNote({
      calendarName: existing.calendar.name,
      startsAt: existing.startsAt,
      timezone: existing.timezone,
      hostName: existing.hostUser.name,
      meetingUrl: existing.meetingUrl,
      notes: trimmedReason ? `${trimmedReason}` : existing.notes,
      statusTag: tag,
    });
    await prisma.targetInteraction.updateMany({
      where: { id: existing.interactionId, spaceId },
      data: { note },
    });
  }

  if (existing.accountId && previousStatus !== input.status) {
    if (input.status === "cancelled") {
      await emitFunnelEvent(prisma, {
        spaceId,
        accountId: existing.accountId,
        eventType: "meeting_cancelled",
        factId: existing.id,
        payload: {
          bookingId: existing.id,
          contactId: existing.contactId,
          startsAt: existing.startsAt.toISOString(),
          reason: trimmedReason,
        },
        occurredAt: now.toISOString(),
      });
    } else if (input.status === "no_show") {
      await emitFunnelEvent(prisma, {
        spaceId,
        accountId: existing.accountId,
        eventType: "meeting_no_show",
        factId: existing.id,
        payload: {
          bookingId: existing.id,
          contactId: existing.contactId,
          startsAt: existing.startsAt.toISOString(),
        },
        occurredAt: now.toISOString(),
      });
    }
  }

  return {
    ok: true,
    booking: toMeetingBookingDto(updated as unknown as BookingRowWithRelations),
    previousStatus,
    calendarSlug: existing.calendar.slug,
    sendEmailReminders: existing.calendar.sendEmailReminders,
    externalEventId: existing.externalEventId ?? null,
    externalProvider: coerceExternalProvider(existing.externalProvider),
  };
}

/**
 * Creates a scheduled meeting directly from the internal Hub Agenda (without going through a public slot grid).
 * Uses the selected calendar, or the workspace's first calendar, creating a default calendar if none exists yet.
 * Records a timeline interaction when linked to an account and persists any pasted or generated meeting link.
 */
export async function createInternalMeetingBooking(
  prisma: PrismaClient,
  spaceId: string,
  hostUserId: string,
  input: CreateInternalBookingInput,
  external?: {
    meetingUrl?: string | null;
    externalEventId?: string | null;
    externalProvider?: ExternalCalendarProvider | null;
  },
  now: Date = new Date(),
): Promise<{ ok: true; booking: MeetingBooking } | { ok: false; error: string }> {
  const startsAt = new Date(input.startsAt);
  if (!Number.isFinite(startsAt.getTime())) {
    return { ok: false, error: "Informe data e horário válidos." };
  }
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);

  try {
    return await prisma.$transaction(async (txClient) => {
      const tx = txClient as PrismaClient;

      let calendar = input.calendarId
        ? await tx.bookingCalendar.findFirst({ where: { id: input.calendarId, spaceId } })
        : await tx.bookingCalendar.findFirst({
            where: { spaceId },
            orderBy: [{ active: "desc" }, { createdAt: "asc" }],
          });

      if (input.calendarId && !calendar) {
        return { ok: false, error: "Calendário não encontrado neste espaço." };
      }

      if (!calendar) {
        calendar = await tx.bookingCalendar.create({
          data: {
            spaceId,
            name: "Agenda",
            description: null,
            slug: generateBookingSlug("agenda", randomBytes(6).toString("hex")),
            active: true,
            durationMinutes: input.durationMinutes,
            bufferMinutes: 10,
            timezone: input.timezone,
            minNoticeMinutes: 60,
            maxAdvanceDays: 30,
            availableDays: [1, 2, 3, 4, 5],
            windowStart: "09:00",
            windowEnd: "18:00",
            skipBrazilHolidays: true,
            meetingUrl: null,
            hostUserIds: [hostUserId],
            sendEmailReminders: true,
            sendWhatsappReminders: false,
            createdByUserId: hostUserId,
          },
        });
      }

      await lockHostsInTransaction(tx, [hostUserId]);

      const hostUser = await tx.user.findFirst({
        where: { id: hostUserId },
        select: { name: true },
      });
      const hostName = hostUser?.name ?? "Anfitrião";

      let accountId: string | null = null;
      let guestCompany = input.guestCompany.trim();
      const normalizedEmail = input.guestEmail.trim().toLowerCase();
      const cleanedPhone = input.guestPhone?.trim() || null;

      if (input.accountId) {
        const account = await tx.targetAccount.findFirst({
          where: { id: input.accountId, spaceId, archivedAt: null },
          select: { id: true, name: true, stage: true },
        });
        if (!account) {
          return { ok: false, error: "Conta não encontrada neste espaço." };
        }
        accountId = account.id;
        if (!guestCompany) guestCompany = account.name;
        const previousStage = coerceAccountStage(account.stage);
        if (shouldAdvanceStageOnBooking(previousStage)) {
          await tx.targetAccount.updateMany({
            where: { id: account.id, spaceId },
            data: { stage: "meeting" },
          });
          await emitFunnelEvent(tx, {
            spaceId,
            accountId: account.id,
            eventType: "account_stage_changed",
            factId: `${account.id}:${previousStage}->meeting:${now.toISOString()}`,
            payload: { fromStage: previousStage, toStage: "meeting" },
            occurredAt: now.toISOString(),
          });
        }
      } else if (guestCompany.length >= 2 || normalizedEmail) {
        const resolved = resolveCompanyFromBookingInput({
          guestCompany,
          guestEmail: normalizedEmail,
        });
        if (resolved.ok) {
          const accountResult = await resolveOrCreateAccountForBooking(tx, {
            spaceId,
            guestEmail: normalizedEmail,
            companyName: resolved.companyName,
            corporateDomain: resolved.corporateDomain,
            hostUserId,
            now,
          });
          accountId = accountResult.accountId;
          if (!guestCompany) guestCompany = accountResult.accountName;
        }
      }

      let contactId: string | null = null;
      if (input.contactId && accountId) {
        const existingContact = await tx.targetContact.findFirst({
          where: { id: input.contactId, spaceId, accountId },
          select: { id: true },
        });
        contactId = existingContact?.id ?? null;
      }
      if (!contactId && accountId && input.guestName.trim()) {
        const contact = await addContactToAccount(tx, {
          spaceId,
          accountId,
          name: input.guestName.trim(),
          ...(normalizedEmail ? { email: normalizedEmail } : {}),
          ...(cleanedPhone ? { phone: cleanedPhone } : {}),
          createdByUserId: hostUserId,
        });
        contactId = contact.id;
      }

      const finalMeetingUrl =
        external?.meetingUrl?.trim() || input.meetingUrl?.trim() || calendar.meetingUrl || null;
      const meetingTitle = input.title.trim();

      let interactionId: string | null = null;
      if (accountId) {
        const interactionNote = buildMeetingInteractionNote({
          calendarName: meetingTitle || calendar.name,
          startsAt,
          timezone: input.timezone,
          hostName,
          meetingUrl: finalMeetingUrl,
          notes: input.notes,
        });
        const interactionResult = await createInteraction(
          tx,
          spaceId,
          {
            accountId,
            ...(contactId ? { contactId } : {}),
            kind: "meeting",
            occurredAt: startsAt.toISOString(),
            note: interactionNote,
          },
          {
            createdByUserId: hostUserId,
            origin: "booking",
            trustAddress: true,
          },
        );
        if (interactionResult.ok) {
          interactionId = interactionResult.value.id;
        }
      }

      const created = await tx.meetingBooking.create({
        data: {
          spaceId,
          calendarId: calendar.id,
          hostUserId,
          accountId,
          contactId,
          interactionId,
          title: meetingTitle,
          guestName: input.guestName.trim(),
          guestEmail: normalizedEmail,
          guestCompany: guestCompany || input.guestName.trim(),
          guestPhone: cleanedPhone,
          notes: input.notes?.trim() || null,
          startsAt,
          endsAt,
          timezone: input.timezone,
          meetingUrl: finalMeetingUrl,
          externalEventId: external?.externalEventId ?? null,
          externalProvider: external?.externalProvider ?? null,
          status: "scheduled",
          manageToken: generateManageToken(),
        },
        include: bookingInclude,
      });

      if (accountId) {
        await emitFunnelEvent(tx, {
          spaceId,
          accountId,
          eventType: "meeting_booked",
          factId: created.id,
          payload: {
            bookingId: created.id,
            contactId,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            title: meetingTitle,
            calendarProvider: external?.externalProvider ?? "althius",
          },
          occurredAt: now.toISOString(),
        });
      }

      return {
        ok: true,
        booking: toMeetingBookingDto(created as unknown as BookingRowWithRelations),
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        error: "Já existe uma reunião agendada exatamente neste horário para este anfitrião.",
      };
    }
    throw error;
  }
}

/**
 * Persists the external calendar event reference (Google Calendar / Outlook) and optional generated
 * meeting link onto an existing booking and its linked account timeline interaction.
 */
export async function attachExternalCalendarEventToBooking(
  prisma: PrismaClient,
  input: {
    spaceId: string;
    bookingId: string;
    externalEventId: string | null;
    externalProvider: ExternalCalendarProvider;
    meetingUrl?: string | null;
  },
): Promise<void> {
  const existing = await prisma.meetingBooking.findFirst({
    where: { id: input.bookingId, spaceId: input.spaceId },
    include: { ...bookingInclude, calendar: true },
  });
  if (!existing) return;

  const nextUrl = input.meetingUrl?.trim() || existing.meetingUrl;
  await prisma.meetingBooking.update({
    where: { id: existing.id },
    data: {
      ...(input.externalEventId ? { externalEventId: input.externalEventId } : {}),
      externalProvider: input.externalProvider,
      ...(nextUrl ? { meetingUrl: nextUrl } : {}),
    },
  });

  if (
    nextUrl &&
    nextUrl !== existing.meetingUrl &&
    existing.interactionId &&
    typeof prisma.targetInteraction?.updateMany === "function"
  ) {
    const note = buildMeetingInteractionNote({
      calendarName:
        (existing as unknown as { title?: string | null }).title || existing.calendar.name,
      startsAt: existing.startsAt,
      timezone: existing.timezone,
      hostName: existing.hostUser.name,
      meetingUrl: nextUrl,
      notes: existing.notes,
    });
    await prisma.targetInteraction.updateMany({
      where: { id: existing.interactionId, spaceId: input.spaceId },
      data: { note },
    });
  }
}
