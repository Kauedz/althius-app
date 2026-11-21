import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ setTranscript: vi.fn(), audio: vi.fn() }));
vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  interactionAudio: db.audio,
  setInteractionTranscript: db.setTranscript,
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
  voice.transcribe.mockReset();
  notify.mockClear();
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
    expect(db.audio).toHaveBeenCalledWith({}, "ws", "i-1");
  });

  it("refuses a visitor and answers 404 for an interaction with no voice message", async () => {
    expect((await app(false).request("/api/interactions/i-1/audio")).status).toBe(401);
    db.audio.mockResolvedValue(null);
    expect((await app(true).request("/api/interactions/i-2/audio")).status).toBe(404);
  });
});
