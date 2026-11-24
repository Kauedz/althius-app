import { describe, expect, it, vi } from "vitest";
import {
  acceptCallAnalysisNote,
  attachInteractionAudio,
  discardCallAnalysisNote,
  enqueueCallAnalysis,
  toCallAnalysisDto,
} from "./call-intelligence.js";

const NOW = new Date("2026-11-23T12:00:00.000Z");

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "ca-1",
    spaceId: "ws-1",
    accountId: "acc-1",
    interactionId: "int-1",
    audioRef: "artifact:art-1",
    transcriptStatus: "completed",
    transcript: "Cliente pediu proposta até sexta-feira.",
    transcriptError: null,
    transcribedAt: NOW,
    summaryStatus: "completed",
    summary: "Cliente interessado pediu proposta até sexta-feira.",
    actionItems: ["Enviar proposta até sexta-feira"],
    suggestedNote: "Ligação comercial: cliente pediu proposta até sexta.",
    suggestedNextStep: "Enviar proposta até sexta-feira",
    meetingAgreed: true,
    followUpDraft: {
      channel: "whatsapp",
      subject: null,
      body: "Oi, conforme combinamos na ligação, segue o resumo e a proposta.",
    },
    followUpSequenceId: null,
    summaryError: null,
    summaryModel: "openai/gpt-4o-mini",
    summarizedAt: NOW,
    noteStatus: "pending",
    acceptedNoteId: null,
    requestedByUserId: "u-1",
    attempts: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("call intelligence db helpers", () => {
  it("maps an InteractionCallAnalysis row to DTO cleanly", () => {
    const dto = toCallAnalysisDto(makeRow() as never);
    expect(dto.transcriptStatus).toBe("completed");
    expect(dto.summaryStatus).toBe("completed");
    expect(dto.actionItems).toEqual(["Enviar proposta até sexta-feira"]);
    expect(dto.meetingAgreed).toBe(true);
    expect(dto.followUpDraft?.channel).toBe("whatsapp");
    expect(dto.noteStatus).toBe("pending");
  });

  it("is idempotent when enqueuing the same already-completed audio without forceReprocess", async () => {
    const existing = makeRow();
    const update = vi.fn();
    const create = vi.fn();
    const prisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => existing),
        create,
        update,
      },
    } as never;

    const result = await enqueueCallAnalysis(prisma, {
      spaceId: "ws-1",
      accountId: "acc-1",
      interactionId: "int-1",
      audioRef: "artifact:art-1",
    });

    expect(result).toBe(existing);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("preserves an existing completed transcript when reprocessing only a missing/failed summary", async () => {
    const existing = makeRow({
      summaryStatus: "no_model",
      summary: null,
      summaryError: "no_model",
    });
    const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...existing,
      ...data,
    }));
    const prisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => existing),
        create: vi.fn(),
        update,
      },
    } as never;

    const result = await enqueueCallAnalysis(prisma, {
      spaceId: "ws-1",
      accountId: "acc-1",
      interactionId: "int-1",
      audioRef: "artifact:art-1",
      forceReprocess: true,
    });

    expect(result.transcriptStatus).toBe("completed");
    expect(result.summaryStatus).toBe("pending");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ summaryStatus: "pending", summaryError: null }),
      }),
    );
  });

  it("marks interactions without audio as no_audio / skipped without error", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...makeRow(),
      ...data,
    }));
    const prisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => null),
        create,
        update: vi.fn(),
      },
    } as never;

    const result = await enqueueCallAnalysis(prisma, {
      spaceId: "ws-1",
      accountId: "acc-1",
      interactionId: "int-no-audio",
      audioRef: null,
    });

    expect(result.transcriptStatus).toBe("no_audio");
    expect(result.summaryStatus).toBe("skipped");
  });

  it("attaches uploaded audio to a live interaction and refuses archived accounts", async () => {
    const updateInteraction = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "int-1",
      spaceId: "ws-1",
      accountId: "acc-1",
      ...data,
    }));
    const createAnalysis = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...makeRow(),
      ...data,
    }));
    const prisma = {
      targetInteraction: {
        findFirst: vi.fn(async () => ({
          id: "int-1",
          accountId: "acc-1",
          createdByUserId: "u-1",
          account: { archivedAt: null },
        })),
        update: updateInteraction,
      },
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => null),
        create: createAnalysis,
        update: vi.fn(),
      },
    } as never;

    const ok = await attachInteractionAudio(
      prisma,
      "ws-1",
      "int-1",
      { url: "artifact:art-9", type: "audio/wav", durationMs: 4200 },
      "u-1",
    );
    expect(ok.ok).toBe(true);
    expect(updateInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { mediaUrl: "artifact:art-9", mediaType: "audio/wav", mediaDurationMs: 4200 },
      }),
    );

    const archivedPrisma = {
      targetInteraction: {
        findFirst: vi.fn(async () => ({
          id: "int-1",
          accountId: "acc-1",
          account: { archivedAt: NOW },
        })),
      },
      interactionCallAnalysis: {},
    } as never;
    const refused = await attachInteractionAudio(archivedPrisma, "ws-1", "int-1", {
      url: "artifact:art-9",
      type: "audio/wav",
    });
    expect(refused).toEqual({ ok: false, error: "Account is archived." });
  });

  it("accepts a suggested note into AccountNote idempotently without creating duplicates", async () => {
    let state = makeRow();
    let createdNotes = 0;
    const savedNote = {
      id: "note-1",
      spaceId: "ws-1",
      accountId: "acc-1",
      body: "Nota editada pelo vendedor.",
      source: "manual",
      provider: null,
      externalId: null,
      authorUserId: "u-1",
      authorName: "Ana",
      occurredAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const prisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => state),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          state = { ...state, ...data };
          return state;
        }),
      },
      accountNote: {
        create: vi.fn(async () => {
          createdNotes += 1;
          return savedNote;
        }),
        findFirst: vi.fn(async () => (createdNotes > 0 ? savedNote : null)),
      },
      targetInteraction: {
        findFirst: vi.fn(async () => ({ occurredAt: NOW })),
      },
    } as never;

    const first = await acceptCallAnalysisNote(
      prisma,
      "ws-1",
      "int-1",
      { userId: "u-1", name: "Ana" },
      "Nota editada pelo vendedor.",
      NOW,
    );
    expect(first.ok).toBe(true);
    expect(createdNotes).toBe(1);
    expect(state.noteStatus).toBe("accepted");
    expect(state.acceptedNoteId).toBe("note-1");

    // Calling accept a second time must return the existing note without duplicating it.
    const second = await acceptCallAnalysisNote(
      prisma,
      "ws-1",
      "int-1",
      { userId: "u-1", name: "Ana" },
      "Outro texto",
      NOW,
    );
    expect(second.ok).toBe(true);
    expect(createdNotes).toBe(1);
  });

  it("discards a pending suggested note and blocks discarding an already accepted note", async () => {
    const row = makeRow({ noteStatus: "pending" });
    const prisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => row),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...row, ...data })),
      },
    } as never;

    const discarded = await discardCallAnalysisNote(prisma, "ws-1", "int-1");
    expect(discarded.ok && discarded.value.noteStatus).toBe("discarded");

    const acceptedPrisma = {
      interactionCallAnalysis: {
        findFirst: vi.fn(async () => makeRow({ noteStatus: "accepted", acceptedNoteId: "note-1" })),
      },
    } as never;
    const refused = await discardCallAnalysisNote(acceptedPrisma, "ws-1", "int-1");
    expect(refused.ok).toBe(false);
  });
});
