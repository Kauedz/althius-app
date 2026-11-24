import type {
  AccountNote,
  CallAnalysis,
  CallFollowUpDraft,
  CallNoteStatus,
  CallSummaryStatus,
  CallTranscriptStatus,
} from "@althius/contracts";
import {
  ACCOUNT_NOTE_MAX_LENGTH,
  CALL_NOTE_STATUSES,
  CALL_SUMMARY_STATUSES,
  CALL_TRANSCRIPT_STATUSES,
  CallFollowUpDraftSchema,
} from "@althius/contracts";
import type { AccountOpResult } from "./accounts.js";
import type {
  AccountNote as AccountNoteRow,
  InteractionCallAnalysis as CallAnalysisRow,
  TargetInteraction as InteractionRow,
  PrismaClient,
} from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

/** Realtime topic published via Postgres NOTIFY so the worker picks up pending call analyses at once. */
export const CALL_INTELLIGENCE_REALTIME_TOPIC = "call:intelligence";

function coerceTranscriptStatus(value: string): CallTranscriptStatus {
  return (CALL_TRANSCRIPT_STATUSES as readonly string[]).includes(value)
    ? (value as CallTranscriptStatus)
    : "pending";
}

function coerceSummaryStatus(value: string): CallSummaryStatus {
  return (CALL_SUMMARY_STATUSES as readonly string[]).includes(value)
    ? (value as CallSummaryStatus)
    : "pending";
}

function coerceNoteStatus(value: string): CallNoteStatus {
  return (CALL_NOTE_STATUSES as readonly string[]).includes(value)
    ? (value as CallNoteStatus)
    : "pending";
}

function parseActionItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim())
    .slice(0, 20);
}

function parseFollowUpDraft(value: unknown): CallFollowUpDraft | null {
  if (!value || typeof value !== "object") return null;
  const parsed = CallFollowUpDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function toCallAnalysisDto(row: CallAnalysisRow): CallAnalysis {
  return {
    id: row.id,
    interactionId: row.interactionId,
    transcriptStatus: coerceTranscriptStatus(row.transcriptStatus),
    transcript: row.transcript ?? null,
    transcriptError: row.transcriptError ?? null,
    transcribedAt: row.transcribedAt ? row.transcribedAt.toISOString() : null,
    summaryStatus: coerceSummaryStatus(row.summaryStatus),
    summary: row.summary ?? null,
    actionItems: parseActionItems(row.actionItems),
    suggestedNote: row.suggestedNote ?? null,
    suggestedNextStep: row.suggestedNextStep ?? null,
    meetingAgreed: typeof row.meetingAgreed === "boolean" ? row.meetingAgreed : null,
    followUpDraft: parseFollowUpDraft(row.followUpDraft),
    followUpSequenceId: row.followUpSequenceId ?? null,
    summaryError: row.summaryError ?? null,
    summaryModel: row.summaryModel ?? null,
    summarizedAt: row.summarizedAt ? row.summarizedAt.toISOString() : null,
    noteStatus: coerceNoteStatus(row.noteStatus),
    acceptedNoteId: row.acceptedNoteId ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function notifyCallIntelligence(
  prisma: Partial<Pick<PrismaClient, "$queryRawUnsafe">>,
  interactionId: string,
): Promise<void> {
  if (typeof prisma.$queryRawUnsafe !== "function") return;
  await prisma
    .$queryRawUnsafe(
      "SELECT pg_notify($1, $2)",
      "althius_events",
      JSON.stringify({ topic: CALL_INTELLIGENCE_REALTIME_TOPIC, payload: interactionId }),
    )
    .catch(() => undefined);
}

/**
 * Creates or updates the single analysis record for an interaction (1:1 by `interactionId`).
 * Idempotent: if the same audio was already transcribed and summarized and `forceReprocess` is false,
 * nothing is overwritten. When the transcript already succeeded and only the summary failed or lacked
 * a client model, re-enqueuing preserves the transcript and retries only the summary.
 */
export async function enqueueCallAnalysis(
  prisma: Pick<PrismaClient, "interactionCallAnalysis"> &
    Partial<Pick<PrismaClient, "$queryRawUnsafe">>,
  input: {
    spaceId: string;
    accountId: string;
    interactionId: string;
    audioRef: string | null;
    requestedByUserId?: string | null;
    forceReprocess?: boolean;
  },
): Promise<CallAnalysisRow> {
  const existing = await prisma.interactionCallAnalysis.findFirst({
    where: { interactionId: input.interactionId, spaceId: input.spaceId },
  });

  if (!existing) {
    const hasAudio = Boolean(input.audioRef);
    const created = await prisma.interactionCallAnalysis.create({
      data: {
        spaceId: input.spaceId,
        accountId: input.accountId,
        interactionId: input.interactionId,
        audioRef: input.audioRef,
        transcriptStatus: hasAudio ? "pending" : "no_audio",
        summaryStatus: hasAudio ? "pending" : "skipped",
        requestedByUserId: input.requestedByUserId ?? null,
      },
    });
    if (hasAudio) await notifyCallIntelligence(prisma, input.interactionId);
    return created;
  }

  const sameAudio = Boolean(input.audioRef && existing.audioRef === input.audioRef);
  if (
    !input.forceReprocess &&
    sameAudio &&
    existing.transcriptStatus === "completed" &&
    existing.summaryStatus === "completed"
  ) {
    return existing;
  }

  const hasAudio = Boolean(input.audioRef);
  const keepTranscript =
    sameAudio && existing.transcriptStatus === "completed" && Boolean(existing.transcript?.trim());

  const updated = await prisma.interactionCallAnalysis.update({
    where: { id: existing.id },
    data: {
      audioRef: input.audioRef,
      requestedByUserId: input.requestedByUserId ?? existing.requestedByUserId,
      ...(hasAudio
        ? keepTranscript
          ? {
              summaryStatus: "pending",
              summaryError: null,
            }
          : {
              transcriptStatus: "pending",
              transcriptError: null,
              summaryStatus: "pending",
              summaryError: null,
            }
        : {
            transcriptStatus: "no_audio",
            transcriptError: null,
            summaryStatus: "skipped",
            summaryError: null,
          }),
    },
  });
  if (hasAudio) await notifyCallIntelligence(prisma, input.interactionId);
  return updated;
}

/**
 * Attaches an uploaded audio file to an existing interaction (typically a manual `call` record)
 * and queues asynchronous local Whisper transcription + client-model summary.
 */
export async function attachInteractionAudio(
  prisma: Pick<PrismaClient, "targetInteraction" | "interactionCallAnalysis"> &
    Partial<Pick<PrismaClient, "$queryRawUnsafe">>,
  spaceId: string,
  interactionId: string,
  media: { url: string; type: string; durationMs?: number | null },
  requestedByUserId?: string | null,
): Promise<AccountOpResult<{ interaction: InteractionRow; analysis: CallAnalysisRow }>> {
  const row = await prisma.targetInteraction.findFirst({
    where: { id: interactionId, spaceId },
    include: { account: { select: { archivedAt: true } } },
  });
  if (!row) return { ok: false, error: "Interaction not found." };
  if (row.account.archivedAt) return { ok: false, error: "Account is archived." };

  const interaction = await prisma.targetInteraction.update({
    where: { id: row.id },
    data: {
      mediaUrl: media.url,
      mediaType: media.type,
      mediaDurationMs: media.durationMs ?? null,
    },
  });
  const analysis = await enqueueCallAnalysis(prisma, {
    spaceId,
    accountId: row.accountId,
    interactionId: row.id,
    audioRef: media.url,
    requestedByUserId: requestedByUserId ?? row.createdByUserId ?? null,
    forceReprocess: true,
  });
  return { ok: true, value: { interaction, analysis } };
}

/**
 * Accepts the suggested call note (optionally edited) and writes it as a manual `AccountNote`.
 * Idempotent: if already accepted and the `AccountNote` still exists, returns the existing pair
 * without creating a duplicate note.
 */
export async function acceptCallAnalysisNote(
  prisma: Pick<PrismaClient, "interactionCallAnalysis" | "accountNote" | "targetInteraction">,
  spaceId: string,
  interactionId: string,
  author: { userId: string; name: string },
  editedBody?: string,
  now: Date = new Date(),
): Promise<AccountOpResult<{ analysis: CallAnalysisRow; note: AccountNoteRow }>> {
  const analysis = await prisma.interactionCallAnalysis.findFirst({
    where: { interactionId, spaceId },
  });
  if (!analysis) return { ok: false, error: "Call summary not found." };

  if (analysis.noteStatus === "accepted" && analysis.acceptedNoteId) {
    const existingNote = await prisma.accountNote.findFirst({
      where: { id: analysis.acceptedNoteId, spaceId },
    });
    if (existingNote) {
      return { ok: true, value: { analysis, note: existingNote } };
    }
  }

  const candidate = (editedBody ?? analysis.suggestedNote ?? analysis.summary ?? "").trim();
  if (!candidate) {
    return { ok: false, error: "There is no suggested note to accept yet." };
  }
  const body = candidate.slice(0, ACCOUNT_NOTE_MAX_LENGTH);

  const interaction = await prisma.targetInteraction.findFirst({
    where: { id: interactionId, spaceId },
    select: { occurredAt: true },
  });

  const note = await prisma.accountNote.create({
    data: {
      spaceId,
      accountId: analysis.accountId,
      body,
      source: "manual",
      authorUserId: author.userId,
      authorName: author.name,
      occurredAt: interaction?.occurredAt ?? now,
    },
  });

  const updated = await prisma.interactionCallAnalysis.update({
    where: { id: analysis.id },
    data: {
      noteStatus: "accepted",
      acceptedNoteId: note.id,
      suggestedNote: body,
    },
  });

  return { ok: true, value: { analysis: updated, note } };
}

/** Marks the suggested note from a call summary as discarded without deleting the interaction or transcript. */
export async function discardCallAnalysisNote(
  prisma: Pick<PrismaClient, "interactionCallAnalysis">,
  spaceId: string,
  interactionId: string,
): Promise<AccountOpResult<CallAnalysisRow>> {
  const analysis = await prisma.interactionCallAnalysis.findFirst({
    where: { interactionId, spaceId },
  });
  if (!analysis) return { ok: false, error: "Call summary not found." };
  if (analysis.noteStatus === "accepted") {
    return { ok: false, error: "This note was already saved to the account." };
  }
  const updated = await prisma.interactionCallAnalysis.update({
    where: { id: analysis.id },
    data: { noteStatus: "discarded" },
  });
  return { ok: true, value: updated };
}

/** Links a proposed follow-up sequence (approval draft) to the call analysis idempotently. */
export async function recordCallFollowUpSequence(
  prisma: Pick<PrismaClient, "interactionCallAnalysis">,
  spaceId: string,
  interactionId: string,
  sequenceId: string,
  draft?: CallFollowUpDraft | null,
): Promise<CallAnalysisRow | null> {
  const existing = await prisma.interactionCallAnalysis.findFirst({
    where: { interactionId, spaceId },
  });
  if (!existing) return null;
  if (existing.followUpSequenceId) return existing;
  return prisma.interactionCallAnalysis.update({
    where: { id: existing.id },
    data: {
      followUpSequenceId: sequenceId,
      ...(draft ? { followUpDraft: draft as unknown as Prisma.InputJsonValue } : {}),
    },
  });
}

export type AcceptedCallNoteResult = {
  analysis: CallAnalysis;
  note: AccountNote;
};
