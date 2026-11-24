import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  setTranscript: vi.fn(),
  audio: vi.fn(),
  attachAudio: vi.fn(),
}));
vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  interactionAudio: db.audio,
  setInteractionTranscript: db.setTranscript,
  attachInteractionAudio: db.attachAudio,
  runAsSystem: (_reason: string, fn: () => unknown) => fn(),
  runAsTenant: (_tenant: unknown, fn: () => unknown) => fn(),
}));
const voice = vi.hoisted(() => ({ transcribe: vi.fn() }));
vi.mock("./voice.js", () => ({ transcribeVoice: voice.transcribe }));

import { NoVoiceConfigured } from "@althius/adapters";
import { mountInteractionAudioRoute, transcribeBridgedAudio } from "./bridged-audio.js";

const audio = {
  interactionId: "i-1",
  spaceId: "ws",
  userId: "u1",
  url: "mxc://althius.local/abc",
  mimeType: "audio/ogg; codecs=opus",
};
const matrix = {
  downloadMedia: vi.fn(async () => ({
    bytes: new Uint8Array([1, 2, 3]),
    contentType: "audio/ogg",
  })),
};
const prisma = { user: { findUnique: vi.fn(async () => ({ email: "owner@example.test" })) } };
const notify = vi.fn(async () => undefined);
const deps = () => ({
  prisma: prisma as never,
  matrix,
  voice: {} as never,
  accountEvents: { notify },
});

beforeEach(() => {
  db.setTranscript.mockReset();
  db.audio.mockReset();
  db.attachAudio.mockReset();
  voice.transcribe.mockReset();
  notify.mockClear();
  matrix.downloadMedia.mockClear();
});

describe("transcribeBridgedAudio", () => {
  it("writes what the voice message said, read with the chat owner's speech-to-text", async () => {
    voice.transcribe.mockResolvedValue({ text: " Pode me ligar amanhã? " });
    await transcribeBridgedAudio(deps(), audio);
    expect(voice.transcribe).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ userId: "u1", spaceId: "ws" }),
      expect.objectContaining({ mimeType: "audio/ogg" }),
    );
    expect(db.setTranscript).toHaveBeenCalledWith(prisma, "ws", "i-1", " Pode me ligar amanhã? ");
    expect(notify).toHaveBeenCalledWith("ws");
  });

  it("leaves the player alone when no speech-to-text is set up", async () => {
    voice.transcribe.mockRejectedValue(new NoVoiceConfigured("key"));
    await transcribeBridgedAudio(deps(), audio);
    expect(db.setTranscript).not.toHaveBeenCalled();
  });
});

describe("GET /api/interactions/:id/audio", () => {
  const actor = { userId: "u1", spaceId: "ws", email: "a@example.test", isDeploymentOwner: false };
  const app = (signedIn: boolean) => {
    const hono = new Hono();
    mountInteractionAudioRoute(hono, { prisma: {} as never, matrix }, async () =>
      signedIn ? actor : null,
    );
    return hono;
  };

  it("plays a voice message of the asker's space with its own type", async () => {
    db.audio.mockResolvedValue({ url: audio.url, type: "audio/ogg; codecs=opus" });
    const response = await app(true).request("/api/interactions/i-1/audio");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/ogg; codecs=opus");
    expect(db.audio).toHaveBeenCalledWith({}, "ws", "i-1", "u1");
  });

  it("answers not found to someone who may not hear the conversation", async () => {
    db.audio.mockResolvedValue(null);
    const response = await app(true).request("/api/interactions/i-1/audio");
    expect(response.status).toBe(404);
    expect(matrix.downloadMedia).not.toHaveBeenCalled();
  });

  it("refuses a visitor and answers 404 for an interaction with no voice message", async () => {
    expect((await app(false).request("/api/interactions/i-1/audio")).status).toBe(401);
    db.audio.mockResolvedValue(null);
    expect((await app(true).request("/api/interactions/i-2/audio")).status).toBe(404);
  });

  it("plays uploaded call audio stored in ArtifactStore", async () => {
    const hono = new Hono();
    const artifacts = {
      get: vi.fn(async () => new Uint8Array([82, 73, 70, 70])),
      put: vi.fn(),
    };
    mountInteractionAudioRoute(hono, { prisma: {} as never, artifacts }, async () => actor);
    db.audio.mockResolvedValue({ url: "artifact:art-42", type: "audio/wav" });
    const response = await hono.request("/api/interactions/i-42/audio");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    expect(artifacts.get).toHaveBeenCalledWith(
      "art-42",
      expect.objectContaining({ spaceId: "ws", userId: "u1" }),
    );
  });
});

describe("POST /api/interactions/:id/audio", () => {
  const actor = { userId: "u1", spaceId: "ws", email: "a@example.test", isDeploymentOwner: false };

  it("stores uploaded call audio in ArtifactStore and enqueues call.analyze asynchronously", async () => {
    const hono = new Hono();
    const now = new Date("2026-11-23T12:00:00.000Z");
    const prisma = {
      targetInteraction: {
        findFirst: vi.fn(async () => ({
          id: "i-call-1",
          spaceId: "ws",
          accountId: "acc-1",
          account: { archivedAt: null },
        })),
      },
    };
    const artifacts = {
      put: vi.fn(async () => ({ id: "art-call-1", hash: "4" })),
      get: vi.fn(),
    };
    const jobs = { enqueue: vi.fn(async () => undefined) };
    const accountEvents = { notify: vi.fn(async () => undefined) };
    db.attachAudio.mockResolvedValue({
      ok: true,
      value: {
        interaction: {
          id: "i-call-1",
          accountId: "acc-1",
          contactId: null,
          kind: "call",
          channel: "phone",
          occurredAt: now,
          note: null,
          address: null,
          origin: "manual",
          mediaUrl: "artifact:art-call-1",
          mediaType: "audio/wav",
          mediaDurationMs: 1500,
        },
        analysis: {
          id: "ca-1",
          interactionId: "i-call-1",
          transcriptStatus: "pending",
          transcript: null,
          transcriptError: null,
          transcribedAt: null,
          summaryStatus: "pending",
          summary: null,
          actionItems: [],
          suggestedNote: null,
          suggestedNextStep: null,
          meetingAgreed: null,
          followUpDraft: null,
          followUpSequenceId: null,
          summaryError: null,
          summaryModel: null,
          summarizedAt: null,
          noteStatus: "pending",
          acceptedNoteId: null,
          updatedAt: now,
        },
      },
    });
    mountInteractionAudioRoute(
      hono,
      { prisma: prisma as never, artifacts, jobs, accountEvents },
      async () => actor,
    );

    const response = await hono.request("/api/interactions/i-call-1/audio", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        mimeType: "audio/wav",
        durationMs: 1500,
      }),
    });

    expect(response.status).toBe(200);
    expect(artifacts.put).toHaveBeenCalledTimes(1);
    expect(db.attachAudio).toHaveBeenCalledWith(
      prisma,
      "ws",
      "i-call-1",
      { url: "artifact:art-call-1", type: "audio/wav", durationMs: 1500 },
      "u1",
    );
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "call.analyze",
        payload: { interactionId: "i-call-1" },
        replaceKey: "call.analyze:i-call-1",
        keepExisting: true,
      }),
    );
    expect(accountEvents.notify).toHaveBeenCalledWith("ws");
  });

  it("rejects non-audio uploads with 400", async () => {
    const hono = new Hono();
    const artifacts = { put: vi.fn(), get: vi.fn() };
    mountInteractionAudioRoute(hono, { prisma: {} as never, artifacts }, async () => actor);

    const response = await hono.request("/api/interactions/i-call-1/audio", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from("hello").toString("base64"),
        mimeType: "text/plain",
      }),
    });

    expect(response.status).toBe(400);
    expect(artifacts.put).not.toHaveBeenCalled();
  });

  it("refuses to attach audio when the interaction is outside the actor's visibility", async () => {
    const hono = new Hono();
    const findFirst = vi.fn(async (_args: unknown) => null);
    const artifacts = { put: vi.fn(), get: vi.fn() };
    mountInteractionAudioRoute(
      hono,
      { prisma: { targetInteraction: { findFirst } } as never, artifacts },
      async () => actor,
    );

    const response = await hono.request("/api/interactions/i-call-1/audio", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        mimeType: "audio/wav",
        durationMs: 1500,
      }),
    });

    expect(response.status).toBe(404);
    expect(artifacts.put).not.toHaveBeenCalled();
    const args = findFirst.mock.calls[0]?.[0] as { where: { OR: unknown[] } } | undefined;
    expect(args?.where.OR).toEqual([
      { viaUserId: null },
      { viaUserId: "u1" },
      { account: { assignedUserId: "u1" } },
    ]);
  });
});
