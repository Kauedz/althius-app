import type { AdapterContext, ArtifactStore, JobPublisher } from "@althius/adapter-kit";
import { callAnalyzeJob } from "@althius/adapter-kit";
import type { MatrixClient } from "@althius/adapters";
import { ARTIFACT_MEDIA_PREFIX, MAX_TRANSCRIBE_BYTES, NoVoiceConfigured } from "@althius/adapters";
import type { Actor } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  attachInteractionAudio,
  interactionAudio,
  interactionVisibleTo,
  runAsSystem,
  runAsTenant,
  setInteractionTranscript,
  toInteractionDto,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import type { Context, Hono } from "hono";
import { readBoundedBody } from "./http-body.js";
import type { VoiceDeps } from "./voice.js";
import { transcribeVoice } from "./voice.js";

/** A voice message the person sent through a bridge, just recorded on an account. */
export type BridgedAudio = {
  interactionId: string;
  spaceId: string;
  /** The Althius user whose chat it came in on, whose voice settings transcribe it. */
  userId: string;
  url: string;
  mimeType: string;
};

/**
 * Writes what a voice message said as its interaction's text, with the speech-to-text of the person whose chat it came
 * in on. Without one set up, the message stays a player with no text.
 */
export async function transcribeBridgedAudio(
  deps: {
    prisma: PrismaClient;
    matrix: Pick<MatrixClient, "downloadMedia">;
    voice: VoiceDeps;
    accountEvents: { notify(spaceId: string): Promise<void> };
  },
  audio: BridgedAudio,
): Promise<void> {
  const user = await runAsSystem("read the owner of a bridged chat", () =>
    deps.prisma.user.findUnique({ where: { id: audio.userId }, select: { email: true } }),
  );
  if (!user) return;
  const actor: Actor = {
    userId: audio.userId,
    spaceId: audio.spaceId,
    email: user.email,
    isDeploymentOwner: false,
  };
  const { bytes } = await deps.matrix.downloadMedia(audio.url, MAX_TRANSCRIBE_BYTES);
  let text: string;
  try {
    ({ text } = await runAsTenant(actor, () =>
      transcribeVoice(deps.voice, actor, {
        audio: bytes,
        // The bridge names the codec too ("audio/ogg; codecs=opus"); the type alone is what providers read.
        mimeType: audio.mimeType.split(";")[0]?.trim() || "audio/ogg",
      }),
    ));
  } catch (error) {
    if (error instanceof NoVoiceConfigured) return;
    throw error;
  }
  if (!text.trim()) return;
  await runAsTenant(actor, () =>
    setInteractionTranscript(deps.prisma, audio.spaceId, audio.interactionId, text),
  );
  await deps.accountEvents.notify(audio.spaceId);
}

/** Most bytes one voice message may have when it is played. */
const MAX_PLAYED_BYTES = 25 * 1024 * 1024;
const MAX_AUDIO_JSON_BYTES = 4 * Math.ceil(MAX_TRANSCRIBE_BYTES / 3) + 4096;

const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  mpeg: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  webm: "audio/webm",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
};

function resolveAudioMimeType(rawType: string | undefined, fileName?: string): string | null {
  const clean = (rawType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean.startsWith("audio/")) return clean;
  if (clean === "video/webm" || clean === "video/mp4") {
    return clean === "video/webm" ? "audio/webm" : "audio/mp4";
  }
  const ext = fileName?.split(".").pop()?.trim().toLowerCase();
  if (ext && ext in AUDIO_EXT_MIME) return AUDIO_EXT_MIME[ext] ?? null;
  return null;
}

function parseOptionalDurationMs(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

/**
 * `GET /api/interactions/:id/audio` plays a call recording or voice message in the asker's space,
 * reading bridged audio from the Matrix homeserver (`mxc://`) or uploaded recordings from `ArtifactStore` (`artifact:`).
 *
 * `POST /api/interactions/:id/audio` attaches a manually uploaded call/voice audio file to an existing interaction
 * in the asker's space and enqueues the asynchronous worker job (`call.analyze`) for local Whisper transcription
 * and client-model summary.
 */
export function mountInteractionAudioRoute(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    matrix?: Pick<MatrixClient, "downloadMedia"> | undefined;
    artifacts?: Pick<ArtifactStore, "put" | "get"> | undefined;
    jobs?: Pick<JobPublisher, "enqueue"> | undefined;
    accountEvents?: { notify(spaceId: string): Promise<void> } | undefined;
  },
  authenticate: (c: Context) => Promise<Actor | null>,
): void {
  app.get("/api/interactions/:id/audio", async (c) => {
    const actor = await authenticate(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const audio = await runAsTenant(actor, () =>
      interactionAudio(deps.prisma, actor.spaceId, c.req.param("id"), actor.userId),
    );
    if (!audio) return c.json({ error: "Not found" }, 404);
    try {
      let bytes: Uint8Array;
      if (audio.url.startsWith(ARTIFACT_MEDIA_PREFIX)) {
        if (!deps.artifacts) return c.json({ error: "Audio not available" }, 502);
        const context: AdapterContext = {
          operationId: "interaction-audio:get",
          traceId: "interaction-audio:get",
          spaceId: actor.spaceId,
          userId: actor.userId,
          signal: c.req.raw.signal,
        };
        bytes = await deps.artifacts.get(audio.url.slice(ARTIFACT_MEDIA_PREFIX.length), context);
      } else {
        if (!deps.matrix) return c.json({ error: "Audio not available" }, 502);
        ({ bytes } = await deps.matrix.downloadMedia(audio.url, MAX_PLAYED_BYTES));
      }
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
        "content-type": audio.type,
        "cache-control": "private, max-age=3600",
      });
    } catch (error) {
      getLogger().error("interaction audio", error);
      return c.json({ error: "Audio not available" }, 502);
    }
  });

  app.post("/api/interactions/:id/audio", async (c) => {
    const actor = await authenticate(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    if (!deps.artifacts) {
      return c.json({ error: "Audio upload storage is not available." }, 503);
    }

    const interactionId = c.req.param("id");
    const contentType = (c.req.header("content-type") ?? "").toLowerCase();

    let bytes: Uint8Array;
    let mimeType: string | null = null;
    let fileName = "call-audio";
    let durationMs: number | null = null;

    try {
      if (contentType.includes("multipart/form-data")) {
        const form = await c.req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) {
          return c.json({ error: "Select an audio file to upload." }, 400);
        }
        if (file.size === 0 || file.size > MAX_TRANSCRIBE_BYTES) {
          return c.json({ error: "Audio file is empty or exceeds the 25 MB limit." }, 400);
        }
        fileName = file.name || fileName;
        mimeType = resolveAudioMimeType(file.type, file.name);
        durationMs = parseOptionalDurationMs(form.get("durationMs"));
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        const raw = await readBoundedBody(c.req.raw, MAX_AUDIO_JSON_BYTES);
        if (raw === null) return c.json({ error: "Audio payload is too large." }, 413);
        const body = JSON.parse(raw) as {
          audioBase64?: unknown;
          mimeType?: unknown;
          fileName?: unknown;
          durationMs?: unknown;
        };
        const base64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
        if (!base64) return c.json({ error: "Audio file is empty." }, 400);
        bytes = new Uint8Array(Buffer.from(base64, "base64"));
        if (bytes.byteLength === 0 || bytes.byteLength > MAX_TRANSCRIBE_BYTES) {
          return c.json({ error: "Audio file is empty or exceeds the 25 MB limit." }, 400);
        }
        fileName =
          typeof body.fileName === "string" && body.fileName.trim()
            ? body.fileName.trim()
            : fileName;
        mimeType = resolveAudioMimeType(
          typeof body.mimeType === "string" ? body.mimeType : undefined,
          fileName,
        );
        durationMs = parseOptionalDurationMs(body.durationMs);
      }
    } catch {
      return c.json({ error: "Invalid audio upload." }, 400);
    }

    if (!mimeType) {
      return c.json({ error: "Unsupported file type. Upload an audio recording." }, 400);
    }

    const context: AdapterContext = {
      operationId: `interaction-audio:put:${interactionId}`,
      traceId: `interaction-audio:put:${interactionId}`,
      spaceId: actor.spaceId,
      userId: actor.userId,
      signal: c.req.raw.signal,
    };

    const existing = await runAsTenant(actor, () =>
      deps.prisma.targetInteraction.findFirst({
        where: {
          id: interactionId,
          spaceId: actor.spaceId,
          ...interactionVisibleTo(actor.userId),
        },
        include: { account: { select: { archivedAt: true } } },
      }),
    );
    if (!existing) return c.json({ error: "Interaction not found." }, 404);
    if (existing.account.archivedAt) return c.json({ error: "Account is archived." }, 400);

    const stored = await deps.artifacts.put({ name: fileName, mimeType, bytes }, context);
    const mediaUrl = `${ARTIFACT_MEDIA_PREFIX}${stored.id}`;

    const attached = await runAsTenant(actor, () =>
      attachInteractionAudio(
        deps.prisma,
        actor.spaceId,
        interactionId,
        { url: mediaUrl, type: mimeType, durationMs },
        actor.userId,
      ),
    );
    if (!attached.ok) {
      return c.json({ error: attached.error }, 400);
    }

    if (deps.jobs) {
      await deps.jobs.enqueue(callAnalyzeJob(interactionId)).catch((error) => {
        getLogger().error("call.analyze enqueue failed", error);
      });
    }
    await deps.accountEvents?.notify(actor.spaceId).catch(() => undefined);

    return c.json({
      ok: true,
      interaction: toInteractionDto({
        ...attached.value.interaction,
        callAnalysis: attached.value.analysis,
      }),
    });
  });
}
