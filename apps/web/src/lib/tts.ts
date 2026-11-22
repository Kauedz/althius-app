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

const IDLE: SpeechSnapshot = { status: "idle" };

export interface SpeechStream {
  push(text: string): void;
  end(): void;
  /** Settles once the stream played to its end, was stopped, or failed (with the failure text). */
  done: Promise<string | undefined>;
}

export class Speaker {
  private snapshot: SpeechSnapshot = IDLE;
  private watchers = new Set<(s: SpeechSnapshot) => void>();
  private token = 0;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private settlePlayback: ((finished: boolean) => void) | null = null;
  private request: AbortController | null = null;
  private playbackRate = 1;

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

  stop() {
    this.token += 1;
    this.request?.abort();
    this.request = null;
    if (this.settlePlayback) this.settlePlayback(false);
    else this.teardownAudio();
    if (this.snapshot.status !== "idle" || this.snapshot.error) this.set(IDLE);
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
  speak(text: string, opts: SpeakOptions = {}): Promise<string | undefined> {
    let given = false;
    return this.run(async () => {
      if (given) return null;
      given = true;
      return text;
    }, opts);
  }

  /**
   * A reply read aloud while it is still being written: each piece pushed is spoken after the last, the next one is
   * prepared while the current one plays, and the speaker only goes idle once the stream ended and all of it played.
   */
  stream(opts: SpeakOptions = {}): SpeechStream {
    const pieces: string[] = [];
    let ended = false;
    let wake: (() => void) | null = null;
    const resume = () => {
      wake?.();
      wake = null;
    };
    const done = this.run(async (signal) => {
      while (!pieces.length && !ended && !signal.aborted) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
      }
      return signal.aborted ? null : (pieces.shift() ?? null);
    }, opts);
    return {
      push(text) {
        if (ended || !text.trim()) return;
        pieces.push(text);
        resume();
      },
      end() {
        ended = true;
        resume();
      },
      done,
    };
  }

  /** Speaks every text `next` gives, in order, until it gives null; one utterance is always prepared ahead. */
  private async run(
    next: (signal: AbortSignal) => Promise<string | null>,
    opts: SpeakOptions,
  ): Promise<string | undefined> {
    this.stop();
    const mine = this.token;
    const controller = new AbortController();
    this.request = controller;
    const live = () => this.token === mine && !controller.signal.aborted;
    const spaceId = opts.spaceId ?? selectedSpaceId();
    const finish = (failure?: string) => {
      // A stopped or superseded request reports no failure of its own.
      const mineStill = live();
      if (mineStill) this.set(failure ? { ...IDLE, error: failure } : IDLE);
      if (this.request === controller) this.request = null;
      return mineStill ? failure : undefined;
    };

    this.set({ status: "preparing", botId: opts.botId, messageId: opts.messageId });
    const prepare = (text: string) =>
      withAbort(this.prepare(text, opts, controller.signal, spaceId), controller.signal);
    // Utterances one after another, across every text given.
    async function* utterances() {
      for (let text = await next(controller.signal); text !== null; ) {
        yield* await prepare(text);
        text = await next(controller.signal);
      }
    }
    type Rendered = { blob: Blob; error?: never } | { blob?: never; error: unknown };
    type Item = { utterance: string; rendered: Promise<Rendered> } | { error: unknown } | null;
    const source = utterances();
    // The next utterance starts rendering as soon as it is known, while the current one renders or plays.
    const take = async (): Promise<Item> => {
      let item: IteratorResult<string>;
      try {
        item = await source.next();
      } catch (error) {
        return { error };
      }
      if (item.done) return null;
      const utterance = item.value;
      return {
        utterance,
        rendered: this.render(utterance, opts, controller.signal, spaceId).then(
          (blob) => ({ blob }),
          (error: unknown) => ({ error }),
        ),
      };
    };

    let current = await take();
    for (;;) {
      if (!live()) return;
      if (!current) return finish();
      if (!("rendered" in current)) return finish(errorText(current.error));
      const ahead = take();
      const rendered = await current.rendered;
      if (!live()) return;
      if ("error" in rendered) return finish(errorText(rendered.error));
      this.set({
        status: "speaking",
        botId: opts.botId,
        messageId: opts.messageId,
        caption: current.utterance,
      });
      const finished = await this.play(rendered.blob, live);
      if (!finished || !live()) {
        if (live()) this.set(IDLE);
        if (this.request === controller) this.request = null;
        return;
      }
      current = await ahead;
    }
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
