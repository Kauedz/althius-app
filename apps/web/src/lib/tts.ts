import type { SettingsScope } from "@althius/contracts";
import {
  readVoiceAudio,
  readVoiceError,
  requestDeadline,
  VOICE_RESPONSE_TIMEOUT_MS,
  withAbort,
} from "@althius/core";
import { t } from "@lingui/core/macro";
import { rpc, selectedSpaceId, withSpaceHeaders } from "./rpc.js";
import { errorText, voiceAccountErrorText } from "./user-error.js";

export type SpeechStatus = "idle" | "preparing" | "speaking";

export interface SpeechSnapshot {
  status: SpeechStatus;
  botId?: string;
  messageId?: string;
  caption?: string;
  error?: string;
}

interface SpeakOptions {
  spaceId?: string | null;
  /** Which copy of the voice settings to use; omitted means whichever applies in the space. */
  scope?: SettingsScope;
  voiceId?: string;
  botId?: string;
  messageId?: string;
}

interface PrefetchedClip {
  controller: AbortController;
  promise: Promise<Blob>;
}

const IDLE: SpeechSnapshot = { status: "idle" };
const MAX_PREFETCHED_CLIPS = 4;

export class Speaker {
  private snapshot: SpeechSnapshot = IDLE;
  private watchers = new Set<(s: SpeechSnapshot) => void>();
  private token = 0;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private settlePlayback: ((finished: boolean) => void) | null = null;
  private request: AbortController | null = null;
  private playbackRate = 1;
  private prefetched = new Map<string, PrefetchedClip>();

  /** How fast replies play, 1 being as the voice speaks; it applies at once to what is playing. */
  get rate(): number {
    return this.playbackRate;
  }

  setRate(rate: number) {
    this.playbackRate = rate;
    if (this.audio) this.audio.playbackRate = rate;
  }

  subscribe(fn: (s: SpeechSnapshot) => void): () => void {
    this.watchers.add(fn);
    fn(this.snapshot);
    return () => {
      this.watchers.delete(fn);
    };
  }

  get state(): SpeechSnapshot {
    return this.snapshot;
  }

  private set(next: SpeechSnapshot) {
    this.snapshot = next;
    for (const watcher of [...this.watchers]) watcher(next);
  }

  isSpeaking(messageId?: string): boolean {
    if (this.snapshot.status === "idle") return false;
    return messageId ? this.snapshot.messageId === messageId : true;
  }

  private prefetchKey(text: string, opts: SpeakOptions, spaceId: string | null): string {
    return JSON.stringify([
      spaceId ?? "",
      opts.scope ?? "",
      opts.voiceId ?? "",
      opts.botId ?? "",
      text,
    ]);
  }

  /**
   * Starts synthesizing the next queued sentence while the current sentence plays, so
   * sentence-by-sentence call replies flow with minimal gaps. `stop()` aborts every prefetch.
   */
  prefetch(text: string, opts: SpeakOptions = {}): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const spaceId = opts.spaceId ?? selectedSpaceId();
    const key = this.prefetchKey(trimmed, opts, spaceId);
    if (this.prefetched.has(key)) return;
    if (this.prefetched.size >= MAX_PREFETCHED_CLIPS) {
      const oldest = this.prefetched.keys().next().value;
      if (oldest !== undefined) {
        this.prefetched.get(oldest)?.controller.abort();
        this.prefetched.delete(oldest);
      }
    }
    const controller = new AbortController();
    const promise = this.render(trimmed, opts, controller.signal, spaceId);
    // Avoid unhandled rejections if the clip is later discarded or aborted on barge-in.
    void promise.catch(() => undefined);
    this.prefetched.set(key, { controller, promise });
  }

  private takePrefetch(key: string): PrefetchedClip | undefined {
    const entry = this.prefetched.get(key);
    if (entry) this.prefetched.delete(key);
    return entry;
  }

  private clearPrefetches() {
    for (const entry of this.prefetched.values()) entry.controller.abort();
    this.prefetched.clear();
  }

  private stopCurrent() {
    this.token += 1;
    this.request?.abort();
    this.request = null;
    if (this.settlePlayback) this.settlePlayback(false);
    else this.teardownAudio();
    if (this.snapshot.status !== "idle" || this.snapshot.error) this.set(IDLE);
  }

  stop() {
    this.clearPrefetches();
    this.stopCurrent();
  }

  private teardownAudio() {
    if (this.audio) {
      this.audio.pause();
      this.audio.src = "";
      this.audio = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  /** Resolves with this request's failure text; stopping or superseding it resolves with none. */
  async speak(text: string, opts: SpeakOptions = {}): Promise<string | undefined> {
    const spaceId = opts.spaceId ?? selectedSpaceId();
    const prefetched = this.takePrefetch(this.prefetchKey(text.trim(), opts, spaceId));
    this.stopCurrent();
    const mine = this.token;
    const controller = new AbortController();
    this.request = controller;
    const live = () => this.token === mine && !controller.signal.aborted;

    this.set({ status: "preparing", botId: opts.botId, messageId: opts.messageId });

    if (prefetched) {
      const abortPrefetch = () => prefetched.controller.abort();
      controller.signal.addEventListener("abort", abortPrefetch, { once: true });
      try {
        const blob = await withAbort(prefetched.promise, controller.signal);
        if (!live()) return;
        this.set({
          status: "speaking",
          botId: opts.botId,
          messageId: opts.messageId,
          caption: text.trim(),
        });
        await this.play(blob, live);
        if (live()) this.set(IDLE);
        if (this.request === controller) this.request = null;
        return;
      } catch (error) {
        const failure = live() ? errorText(error) : undefined;
        if (failure) this.set({ ...IDLE, error: failure });
        if (this.request === controller) this.request = null;
        return failure;
      } finally {
        controller.signal.removeEventListener("abort", abortPrefetch);
      }
    }

    let utterances: string[];
    try {
      utterances = await withAbort(
        this.prepare(text, opts, controller.signal, spaceId),
        controller.signal,
      );
    } catch (error) {
      const failure = live() ? errorText(error) : undefined;
      if (failure) this.set({ ...IDLE, error: failure });
      if (this.request === controller) this.request = null;
      return failure;
    }
    if (!live()) return;
    if (!utterances.length) {
      this.set(IDLE);
      if (this.request === controller) this.request = null;
      return;
    }

    type Rendered = { blob: Blob; error?: never } | { blob?: never; error: unknown };
    const render = (utterance: string): Promise<Rendered> =>
      this.render(utterance, opts, controller.signal, spaceId).then(
        (blob) => ({ blob }),
        (error: unknown) => ({ error }),
      );
    let next: Promise<Rendered> | null = render(utterances[0] ?? "");
    for (let i = 0; i < utterances.length; i += 1) {
      const current = next;
      next = i + 1 < utterances.length ? render(utterances[i + 1] ?? "") : null;
      if (!current) break;
      const rendered = await current;
      if ("error" in rendered) {
        const failure = live() ? errorText(rendered.error) : undefined;
        if (failure) this.set({ ...IDLE, error: failure });
        if (this.request === controller) this.request = null;
        return failure;
      }
      if (!live()) return;
      this.set({
        status: "speaking",
        botId: opts.botId,
        messageId: opts.messageId,
        caption: utterances[i],
      });
      const finished = await this.play(rendered.blob, live);
      if (!finished || !live()) {
        if (live()) this.set(IDLE);
        if (this.request === controller) this.request = null;
        return;
      }
    }
    if (live()) this.set(IDLE);
    if (this.request === controller) this.request = null;
  }

  private async prepare(
    text: string,
    opts: SpeakOptions,
    signal: AbortSignal,
    spaceId: string | null,
  ): Promise<string[]> {
    const body = await rpc.voice.prepare(
      { text, voiceId: opts.voiceId, botId: opts.botId, scope: opts.scope },
      { signal, context: { spaceId } },
    );
    if (!body.ready) {
      throw new Error(t`Add a voice provider key and pick a voice in Voice settings.`);
    }
    return body.utterances ?? [];
  }

  private async render(
    text: string,
    opts: SpeakOptions,
    signal: AbortSignal,
    spaceId: string | null,
  ): Promise<Blob> {
    const deadline = requestDeadline(
      VOICE_RESPONSE_TIMEOUT_MS,
      t`Voice request timed out.`,
      signal,
    );
    try {
      const res = await withAbort(
        fetch("/api/voice/speak", {
          method: "POST",
          headers: withSpaceHeaders({ "content-type": "application/json" }, spaceId),
          credentials: "include",
          body: JSON.stringify({
            text,
            voiceId: opts.voiceId,
            botId: opts.botId,
            scope: opts.scope,
          }),
          signal: deadline.signal,
        }),
        deadline.signal,
      );
      if (!res.ok) {
        const body = await readVoiceError(res, deadline.signal);
        throw new Error(voiceAccountErrorText(body) ?? body.error ?? "");
      }
      const bytes = await readVoiceAudio(res, deadline.signal);
      return new Blob([new Uint8Array(bytes)], {
        type: res.headers.get("content-type") ?? "audio/mpeg",
      });
    } finally {
      deadline.dispose();
    }
  }

  private play(blob: Blob, live: () => boolean): Promise<boolean> {
    return new Promise((resolve) => {
      if (!live()) return resolve(false);
      this.teardownAudio();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      // A faster reply keeps the voice's own pitch.
      audio.preservesPitch = true;
      audio.playbackRate = this.playbackRate;
      this.audio = audio;
      this.objectUrl = url;
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        if (this.settlePlayback === done) this.settlePlayback = null;
        if (this.audio === audio) this.teardownAudio();
        resolve(ok);
      };
      this.settlePlayback = done;
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      audio.play().catch(() => done(false));
    });
  }
}

export const speaker = new Speaker();
