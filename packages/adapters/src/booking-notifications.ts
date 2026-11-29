import type { NotificationProvider } from "@althius/adapter-kit";
import {
  bookingManagePath,
  bookingPublicPath,
  formatBookingDateTime,
  localClock,
  NIGHT_BLOCK,
  PRIMARY_BOT_SPAWN_KEY,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createSequence, createThreadMessage, getFunnelSpaceConfig } from "@althius/db";
import { getLogger } from "@althius/logging";
import { parseFunnelTriggerConfig } from "./funnel-triggers.js";
import type { SequenceSender } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

function absoluteBookingUrl(webOrigin: string | undefined, path: string): string {
  const base = (webOrigin ?? "").trim();
  if (!base) return path;
  try {
    return new URL(path, base).href;
  } catch {
    return path;
  }
}

/**
 * Finds a connected email sender in the workspace: prefers the assigned host's Gmail (Composio)
 * or connected `SenderAccount(email)`, falling back to any connected email sender in the space.
 * Returns null if the workspace has no connected email sender.
 */
export async function findSpaceEmailSenderUser(
  prisma: Pick<PrismaClient, "connection" | "senderAccount">,
  spaceId: string,
  preferredUserId?: string | null,
): Promise<string | null> {
  if (preferredUserId) {
    const hostMail = await prisma.connection?.findFirst?.({
      where: {
        spaceId,
        userId: preferredUserId,
        connectorId: "composio",
        provider: "gmail",
        status: "connected",
      },
      select: { userId: true },
    });
    if (hostMail?.userId) return hostMail.userId;

    const hostSender = await prisma.senderAccount?.findFirst?.({
      where: {
        spaceId,
        userId: preferredUserId,
        channel: "email",
        purpose: "sequence",
        status: "connected",
      },
      select: { userId: true },
    });
    if (hostSender?.userId) return hostSender.userId;
  }

  const anyMail = await prisma.connection?.findFirst?.({
    where: {
      spaceId,
      connectorId: "composio",
      provider: "gmail",
      status: "connected",
    },
    orderBy: { updatedAt: "desc" },
    select: { userId: true },
  });
  if (anyMail?.userId) return anyMail.userId;

  const anySender = await prisma.senderAccount?.findFirst?.({
    where: {
      spaceId,
      channel: "email",
      purpose: "sequence",
      status: "connected",
    },
    orderBy: { updatedAt: "desc" },
    select: { userId: true },
  });
  return anySender?.userId ?? null;
}

/**
 * Finds a connected WhatsApp `SenderAccount` in the workspace (`purpose = "sequence"`).
 * Only used when the calendar opted in, the guest provided a phone number, and local hours allow it.
 */
export async function findSpaceWhatsappSenderUser(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  preferredUserId?: string | null,
): Promise<string | null> {
  if (preferredUserId) {
    const hostWa = await prisma.senderAccount?.findFirst?.({
      where: {
        spaceId,
        userId: preferredUserId,
        channel: "whatsapp",
        purpose: "sequence",
        status: "connected",
        matrixLoginId: { not: null },
      },
      select: { userId: true },
    });
    if (hostWa?.userId) return hostWa.userId;
  }

  const anyWa = await prisma.senderAccount?.findFirst?.({
    where: {
      spaceId,
      channel: "whatsapp",
      purpose: "sequence",
      status: "connected",
      matrixLoginId: { not: null },
    },
    orderBy: { updatedAt: "desc" },
    select: { userId: true },
  });
  return anyWa?.userId ?? null;
}

export type BookingTransactionalKind =
  | "confirmation"
  | "reminder_24h"
  | "reminder_1h"
  | "rescheduled"
  | "cancelled";

function buildTransactionalCopy(input: {
  kind: BookingTransactionalKind;
  calendarName: string;
  spaceName: string;
  hostName: string;
  guestName: string;
  startsAt: Date | string;
  timezone: string;
  meetingUrl?: string | null;
  manageUrl?: string | null;
  cancelReason?: string | null;
}): { subject: string; body: string } {
  const firstName = input.guestName.trim().split(/\s+/)[0] || input.guestName;
  const when = formatBookingDateTime(input.startsAt, input.timezone, "pt-BR");

  if (input.kind === "cancelled") {
    return {
      subject: `Reunião cancelada · ${input.calendarName} (${input.spaceName})`,
      body: [
        `Olá ${firstName},`,
        "",
        `Confirmamos o cancelamento da reunião "${input.calendarName}" com ${input.hostName} (${input.spaceName}), marcada para ${when} (${input.timezone}).`,
        input.cancelReason ? `Motivo registrado: ${input.cancelReason}` : null,
        input.manageUrl ? `Se quiser escolher outro horário: ${input.manageUrl}` : null,
      ]
        .filter((line) => line !== null)
        .join("\n"),
    };
  }

  const headline =
    input.kind === "reminder_24h"
      ? `Lembrete: sua reunião "${input.calendarName}" com ${input.hostName} (${input.spaceName}) acontece amanhã.`
      : input.kind === "reminder_1h"
        ? `Lembrete: sua reunião "${input.calendarName}" com ${input.hostName} (${input.spaceName}) começa em cerca de 1 hora.`
        : input.kind === "rescheduled"
          ? `Sua reunião "${input.calendarName}" com ${input.hostName} (${input.spaceName}) foi remarcada.`
          : `Sua reunião "${input.calendarName}" com ${input.hostName} (${input.spaceName}) está confirmada.`;

  const subjectPrefix =
    input.kind === "reminder_24h"
      ? "Lembrete (24h)"
      : input.kind === "reminder_1h"
        ? "Lembrete (1h)"
        : input.kind === "rescheduled"
          ? "Reunião remarcada"
          : "Reunião confirmada";

  return {
    subject: `${subjectPrefix} · ${input.calendarName} (${when})`,
    body: [
      `Olá ${firstName},`,
      "",
      headline,
      "",
      `Data e horário: ${when} (${input.timezone})`,
      `Anfitrião: ${input.hostName}`,
      input.meetingUrl ? `Link da reunião: ${input.meetingUrl}` : null,
      "",
      input.manageUrl ? `Precisa remarcar ou cancelar? Use este link: ${input.manageUrl}` : null,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

/** Checks sequence night-block hours (07:00–22:00) in the calendar's timezone before sending WhatsApp. */
export function isWithinWhatsappTransactionalHours(now: Date, timezone: string): boolean {
  const clock = localClock(now, timezone);
  return clock.time >= NIGHT_BLOCK.end && clock.time < NIGHT_BLOCK.start;
}

/**
 * Sends a transactional confirmation or reminder for a meeting the prospect themselves opted into by booking.
 * - E-mail goes only when the workspace has a connected email sender (`Connection` Gmail or `SenderAccount`).
 * - WhatsApp goes only when opted in, a phone was provided, the workspace has a connected WhatsApp `SenderAccount`,
 *   and local time respects the sequence night block (07:00–22:00).
 * - Never sends SMS or fails the booking flow when no sender is connected.
 */
export async function sendBookingTransactionalNotification(
  deps: {
    prisma: Pick<PrismaClient, "connection" | "senderAccount">;
    outboundSender?: SequenceSender | undefined;
    webOrigin?: string | undefined;
  },
  input: {
    kind: BookingTransactionalKind;
    spaceId: string;
    hostUserId: string;
    hostName: string;
    spaceName: string;
    calendarSlug: string;
    calendarName: string;
    accountId?: string | null;
    contactId?: string | null;
    guestName: string;
    guestEmail: string;
    guestPhone?: string | null;
    startsAt: Date | string;
    timezone: string;
    meetingUrl?: string | null;
    manageToken?: string | null;
    cancelReason?: string | null;
    sendEmail: boolean;
    sendWhatsapp?: boolean;
    now?: Date;
  },
): Promise<{ emailSent: boolean; whatsappSent: boolean }> {
  if (!deps.outboundSender) {
    return { emailSent: false, whatsappSent: false };
  }
  const now = input.now ?? new Date();
  const manageUrl =
    input.kind === "cancelled"
      ? absoluteBookingUrl(deps.webOrigin, bookingPublicPath(input.calendarSlug))
      : input.manageToken
        ? absoluteBookingUrl(
            deps.webOrigin,
            bookingManagePath(input.calendarSlug, input.manageToken),
          )
        : null;

  const copy = buildTransactionalCopy({
    kind: input.kind,
    calendarName: input.calendarName,
    spaceName: input.spaceName,
    hostName: input.hostName,
    guestName: input.guestName,
    startsAt: input.startsAt,
    timezone: input.timezone,
    meetingUrl: input.meetingUrl,
    manageUrl,
    cancelReason: input.cancelReason,
  });

  let emailSent = false;
  if (input.sendEmail && input.guestEmail) {
    const senderUserId = await findSpaceEmailSenderUser(
      deps.prisma,
      input.spaceId,
      input.hostUserId,
    );
    if (senderUserId) {
      try {
        await deps.outboundSender.send({
          channel: "email",
          spaceId: input.spaceId,
          senderUserId,
          to: {
            name: input.guestName,
            email: input.guestEmail,
            phone: null,
            linkedinUrl: null,
          },
          subject: copy.subject,
          body: copy.body,
          ...(input.accountId ? { accountId: input.accountId } : {}),
          ...(input.contactId ? { contactId: input.contactId } : {}),
        });
        emailSent = true;
      } catch (error) {
        if (!(error instanceof SequenceSendRefused)) {
          getLogger().warn("booking transactional email send failed", {
            kind: input.kind,
            spaceId: input.spaceId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  let whatsappSent = false;
  if (
    input.sendWhatsapp &&
    input.guestPhone?.trim() &&
    isWithinWhatsappTransactionalHours(now, input.timezone)
  ) {
    const waSenderUserId = await findSpaceWhatsappSenderUser(
      deps.prisma,
      input.spaceId,
      input.hostUserId,
    );
    if (waSenderUserId) {
      try {
        await deps.outboundSender.send({
          channel: "whatsapp",
          spaceId: input.spaceId,
          senderUserId: waSenderUserId,
          to: {
            name: input.guestName,
            email: null,
            phone: input.guestPhone.trim(),
            linkedinUrl: null,
          },
          subject: null,
          body: copy.body,
          ...(input.accountId ? { accountId: input.accountId } : {}),
          ...(input.contactId ? { contactId: input.contactId } : {}),
        });
        whatsappSent = true;
      } catch (error) {
        if (!(error instanceof SequenceSendRefused)) {
          getLogger().warn("booking transactional whatsapp send failed", {
            kind: input.kind,
            spaceId: input.spaceId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  return { emailSent, whatsappSent };
}

export type HostBookingNoticeKind = "booked" | "rescheduled" | "cancelled" | "no_show";

/**
 * Notifies the assigned host internally in their primary assistant thread (and optional push).
 * This is strictly internal team notification — never outbound to a prospect.
 */
export async function notifyHostOfBookingEvent(
  deps: {
    prisma: PrismaClient;
    events?: { notify(threadId: string, seq: number): Promise<unknown> } | undefined;
    notifications?: NotificationProvider | undefined;
  },
  input: {
    kind: HostBookingNoticeKind;
    bookingId: string;
    spaceId: string;
    hostUserId: string;
    calendarName: string;
    guestName: string;
    guestCompany: string;
    guestEmail: string;
    startsAt: Date | string;
    timezone: string;
    meetingUrl?: string | null;
    stagePreservedReason?: "discarded" | "in_crm" | null;
    cancelReason?: string | null;
    draftCreatedForApproval?: boolean;
    nonceSuffix?: string;
  },
): Promise<boolean> {
  const when = formatBookingDateTime(input.startsAt, input.timezone, "pt-BR");

  const stageNote =
    input.stagePreservedReason === "discarded"
      ? "Atenção: a conta está marcada como **Descartada** e a etapa não foi alterada automaticamente."
      : input.stagePreservedReason === "in_crm"
        ? "Atenção: a conta já está em sistema externo (`in_crm`) e a etapa não foi alterada automaticamente."
        : null;

  const lines =
    input.kind === "booked"
      ? [
          `Nova reunião agendada · **${input.calendarName}**`,
          `Empresa: **${input.guestCompany}** · Convidado: ${input.guestName} (${input.guestEmail})`,
          `Horário: ${when} (${input.timezone})`,
          input.meetingUrl ? `Link da reunião: ${input.meetingUrl}` : null,
          stageNote,
        ]
      : input.kind === "rescheduled"
        ? [
            `Reunião remarcada · **${input.calendarName}**`,
            `Empresa: **${input.guestCompany}** · Convidado: ${input.guestName}`,
            `Novo horário: ${when} (${input.timezone})`,
            input.meetingUrl ? `Link da reunião: ${input.meetingUrl}` : null,
          ]
        : input.kind === "cancelled"
          ? [
              `Reunião cancelada · **${input.calendarName}**`,
              `Empresa: **${input.guestCompany}** · Convidado: ${input.guestName}`,
              `Horário liberado: ${when} (${input.timezone})`,
              input.cancelReason ? `Motivo: ${input.cancelReason}` : null,
            ]
          : [
              `Não compareceu · **${input.calendarName}**`,
              `Empresa: **${input.guestCompany}** · Convidado: ${input.guestName}`,
              `Horário previsto: ${when} (${input.timezone})`,
              input.draftCreatedForApproval
                ? "Um rascunho de remarcação foi colocado em **Aprovações** para revisão antes de enviar."
                : "Avalie enviar um convite de remarcação em **Aprovações**.",
            ];

  const text = lines.filter(Boolean).join("\n");
  let posted = false;

  if (typeof deps.prisma.thread?.findFirst === "function") {
    const primaryThread = await deps.prisma.thread.findFirst({
      where: {
        spaceId: input.spaceId,
        userId: input.hostUserId,
        bot: { spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
      },
      select: { id: true, botId: true },
    });
    const fallbackThread =
      primaryThread ??
      (await deps.prisma.thread.findFirst({
        where: {
          spaceId: input.spaceId,
          userId: input.hostUserId,
          botId: { not: null },
          bot: { archivedAt: null },
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, botId: true },
      }));

    if (fallbackThread?.botId) {
      const clientNonce = `booking:${input.kind}:${input.bookingId}${input.nonceSuffix ? `:${input.nonceSuffix}` : ""}`;
      try {
        const msg = await createThreadMessage(deps.prisma, {
          threadId: fallbackThread.id,
          role: "bot",
          botId: fallbackThread.botId,
          blocks: [{ kind: "text", text }],
          clientNonce,
        });
        await deps.events?.notify(fallbackThread.id, msg.seq).catch(() => undefined);
        posted = true;
      } catch (error) {
        if (!isUniqueViolation(error)) {
          getLogger().warn("failed to post host booking notice in thread", {
            bookingId: input.bookingId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  if (deps.notifications) {
    const pushTitle =
      input.kind === "booked"
        ? `Nova reunião: ${input.guestCompany}`
        : input.kind === "rescheduled"
          ? `Reunião remarcada: ${input.guestCompany}`
          : input.kind === "cancelled"
            ? `Reunião cancelada: ${input.guestCompany}`
            : `Não compareceu: ${input.guestCompany}`;
    await deps.notifications
      .send(
        {
          kind: "reply",
          title: pushTitle,
          body: `${input.guestName} · ${when}`,
          threadId: `booking:${input.bookingId}`,
        },
        {
          operationId: `booking-notice:${input.kind}`,
          traceId: input.bookingId,
          spaceId: input.spaceId,
          userId: input.hostUserId,
          signal: new AbortController().signal,
        },
      )
      .catch(() => undefined);
  }

  return posted;
}

/**
 * Ensures a no-show generates a human-reviewed reschedule draft in Approvals (`/app/aprovacoes`),
 * NEVER sending a cold follow-up automatically:
 * - If the space already has an active funnel trigger routine handling `meeting_no_show`,
 *   Layer 1 (`reconcileFunnelTriggers`) creates the approval card/draft.
 * - Otherwise, creates a single-step `proposed` sequence draft in Approvals referencing the
 *   calendar's booking link, deduplicated per account.
 */
export async function ensureNoShowRescheduleDraft(
  deps: {
    prisma: PrismaClient;
    webOrigin?: string | undefined;
  },
  input: {
    bookingId: string;
    spaceId: string;
    hostUserId: string;
    accountId: string | null;
    contactId: string | null;
    guestName: string;
    guestCompany: string;
    calendarSlug: string;
    calendarName: string;
  },
): Promise<{ created: boolean; sequenceId: string | null; delegatedToRoutine: boolean }> {
  if (!input.accountId) {
    return { created: false, sequenceId: null, delegatedToRoutine: false };
  }

  // Check if an active Layer 1 funnel trigger routine already handles `meeting_no_show`.
  const funnelConfig = await getFunnelSpaceConfig(deps.prisma, input.spaceId);
  if (funnelConfig.enabled && typeof deps.prisma.routine?.findMany === "function") {
    const routines = await deps.prisma.routine.findMany({
      where: {
        spaceId: input.spaceId,
        active: true,
        funnelTrigger: { not: null as never },
        bot: { archivedAt: null },
      },
      select: { funnelTrigger: true },
    });
    const hasNoShowRoutine = routines.some((r) => {
      const cfg = parseFunnelTriggerConfig(r.funnelTrigger);
      return (
        cfg !== null &&
        (cfg.event === "meeting_no_show" ||
          Boolean(cfg.additionalEvents?.includes("meeting_no_show")))
      );
    });
    if (hasNoShowRoutine) {
      return { created: false, sequenceId: null, delegatedToRoutine: true };
    }
  }

  // Deduplicate: do not pile up multiple proposed reschedule drafts for the same account.
  if (typeof deps.prisma.targetSequence?.findFirst === "function") {
    const existingDraft = await deps.prisma.targetSequence.findFirst({
      where: {
        spaceId: input.spaceId,
        accountId: input.accountId,
        status: "proposed",
      },
      select: { id: true },
    });
    if (existingDraft) {
      return { created: false, sequenceId: existingDraft.id, delegatedToRoutine: false };
    }
  }

  const bookingUrl = absoluteBookingUrl(deps.webOrigin, bookingPublicPath(input.calendarSlug));
  const firstName = input.guestName.trim().split(/\s+/)[0] || input.guestName;
  const draft = await createSequence(
    deps.prisma,
    input.spaceId,
    {
      accountId: input.accountId,
      name: `Remarcação · ${input.guestCompany}`.slice(0, 120),
      steps: [
        {
          channel: "email",
          ...(input.contactId ? { contactId: input.contactId } : {}),
          delayDays: 0,
          title: "Convite de remarcação (no-show)",
          subject: `Vamos remarcar nossa conversa? — ${input.guestCompany}`,
          body: [
            `Olá ${firstName},`,
            "",
            `Não conseguimos nos conectar no horário de "${input.calendarName}". Sem problema — imprevistos acontecem.`,
            "",
            `Se ainda fizer sentido conversarmos, você pode escolher um novo horário direto por aqui: ${bookingUrl}`,
          ].join("\n"),
        },
      ],
    },
    { createdByUserId: input.hostUserId },
    { reach: "skip" },
  );

  if (!draft.ok) {
    return { created: false, sequenceId: null, delegatedToRoutine: false };
  }
  return { created: true, sequenceId: draft.value.id, delegatedToRoutine: false };
}
