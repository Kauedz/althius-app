import type { MatrixClient } from "@althius/adapters";
import { MAX_TRANSCRIBE_BYTES, NoVoiceConfigured } from "@althius/adapters";
import type { Actor } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { interactionAudio, runAsSystem, runAsTenant, setInteractionTranscript } from "@althius/db";
import { getLogger } from "@althius/logging";
import type { Context, Hono } from "hono";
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

/**
 * `GET /api/interactions/:id/audio` plays a voice message the person sent: the account must be in the asker's space,
 * and the sound is read from the bridge's homeserver, so nothing is copied.
 */
export function mountInteractionAudioRoute(
  app: Hono,
  deps: { prisma: PrismaClient; matrix: Pick<MatrixClient, "downloadMedia"> },
  authenticate: (c: Context) => Promise<Actor | null>,
): void {
  app.get("/api/interactions/:id/audio", async (c) => {
    const actor = await authenticate(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const audio = await runAsTenant(actor, () =>
      interactionAudio(deps.prisma, actor.spaceId, c.req.param("id")),
    );
    if (!audio) return c.json({ error: "Not found" }, 404);
    try {
      const { bytes } = await deps.matrix.downloadMedia(audio.url, MAX_PLAYED_BYTES);
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
        "content-type": audio.type,
        "cache-control": "private, max-age=3600",
      });
    } catch (error) {
      getLogger().error("interaction audio", error);
      return c.json({ error: "Audio not available" }, 502);
    }
  });
}
