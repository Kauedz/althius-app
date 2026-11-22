import type { BotAvatarSet, ProductEvent, ThreadMessage, ThreadSnapshot } from "@althius/contracts";
import type { CallExchange } from "@althius/core";
import {
  CALL_FAREWELL_TIMEOUT_MS,
  callClientNonce,
  createCallSendTracker,
  createCallSpeechStream,
  createInterimBargeIn,
  errorStatus,
  isCallBargeIn,
  isFarewell,
  isSecretAskBlock,
  newClientId,
  runThreadSubscription,
  speechFromBlocks,
  spokenDecision,
  spokenMemory,
} from "@althius/core";
import { t } from "@lingui/core/macro";
import { getGlobalBroadcastChannel } from "better-auth/client";
import { useSyncExternalStore } from "react";
import { pickUp } from "./call-pickup.js";
import { dictation } from "./dictation.js";
import {
  newLogoAvatarActivitySource,
  openLogoAvatarActivityFeed,
  webLogoAvatarActivity,
} from "./logo-avatar-activity.js";
import { reportClientError } from "./monitoring";
import { recheckSessionOnUnauthorized, rpc } from "./rpc.js";
import type { SpeechRate } from "./speech-rate.js";
import { readSpeechRate, saveSpeechRate } from "./speech-rate.js";
import { isThreadSnapshotEvent, reduceThreadSnapshot } from "./thread-events.js";
import { speaker } from "./tts.js";
import { errorText } from "./user-error";
import { createVoiceOnset } from "./voice-onset.js";

/** `ringing` until the call picks up; the rest describe the conversation. */
type CallPhase = "ringing" | "listening" | "thinking" | "speaking";

export interface CallState {
  botId: string;
  botName: string;
  botColor: string;
  botAvatarSet?: BotAvatarSet;
  /** When the call picked up; null while it is still ringing. */
  connectedAt: number | null;
  phase: CallPhase;
  muted: boolean;
  /** The call window is tucked away; the call keeps running. */
  minimized: boolean;
  transcriptOpen: boolean;
  caption: string;
  heard: string;
  exchanges: CallExchange[];
  /** How fast the bot's replies play. */
  speechRate: SpeechRate;
}

interface QueuedSpeech {
  text: string;
  botId: string;
  messageId?: string;
  runId?: string;
}

interface CallTurnTiming {
  runId?: string;
  sentAt: number;
  transcriptionMs: number | null;
  routerMs?: number;
  routerDecision?: string;
  routerSource?: string;
  firstWordMs?: number;
  firstAudioMs?: number;
  logged: boolean;
}

const RUN_ACTIVE = ["running", "queued", "leased"];
/**
 * Quiet gap between the last audio frame and opening the microphone.
 * ponytail: one fixed delay for every room and output device; make it adaptive only
 * if a measured tail actually outruns it.
 */
export const ECHO_GUARD_MS = 600;
/**
 * Quiet gap that ends the caller's turn. Shorter than dictation's, so the reply starts sooner: a call is a back and
 * forth, and the caller can talk over the reply to go on.
 */
export const CALL_ENDPOINT_MS = 800;
/** Longest sign-out waits for pending hang-ups while the session still exists. */
export const SIGN_OUT_HANG_UP_MS = 3_000;
/**
 * The last signed-in user a tab confirmed. Signing in elsewhere sends no Better Auth message,
 * so other tabs learn of a new account from this key's storage event.
 */
export const SIGNED_IN_USER_KEY = "althius.signedInUser";
let state: CallState | null = null;
/** The signed-in user this page belongs to; undefined until the session first resolves. */
let identity: string | null | undefined;
/** Other tabs' sign-outs and account changes are watched once a user is signed in. */
let watchingOtherTabs = false;
/** The page is being left for a new session: an answer arriving before it unloads starts nothing. */
let leaving = false;
/** Shared by every message this call sends, so the thread can group one call's exchange. */
let callId = "";
/** Cancels the ringing of a call that is hung up before it picks up. */
let pickup: AbortController | null = null;
/** The bot's opening is playing: nothing else is spoken and the mic waits for it. */
let openingPending = false;
/** Requests for this call that must persist before its server-side hang-up. */
const callSends = createCallSendTracker();
/** Server-side hang-ups still waiting on sends or in flight. */
const hangUps = new Set<Promise<void>>();
/** Bumped when the session ends: a hang-up still queued then would run signed out or as someone else. */
let sessionEpoch = 0;
let transcribe: boolean | undefined;
/** The voice server transcribes at no per-use cost, so the caller's words show while they talk. */
let livePartials = false;
let thread: ThreadSnapshot | null = null;
let feed: {
  controller: AbortController;
  load: () => Promise<ThreadSnapshot | null>;
} | null = null;
/** Every bot message already spoken this call: a streaming message updates many times. */
const spokenMessageIds = new Set<string>();
/** Runs interrupted by caller barge-in: never speak more chunks or final messages from them. */
const interruptedRunIds = new Set<string>();
/** Action runs that already played their short spoken filler. */
const fillerRunIds = new Set<string>();
/** Extracts complete sentences from streaming progress deltas without repeating spoken text. */
const speechStream = createCallSpeechStream();
/** FIFO queue of sentences waiting to be spoken while a reply streams in. */
const speechQueue: QueuedSpeech[] = [];
let speechQueueEpoch = 0;
let drainingSpeech = false;
/** Run id currently streaming into the trailing bot exchange bubble. */
let liveBotExchangeRunId: string | null = null;
/** Run id currently being spoken or streamed so barge-in can suppress its remainder. */
let activeRunId: string | null = null;
/** Per-utterance timing markers for call latency logs. */
let turnTiming: CallTurnTiming | null = null;
let unsubSpeech: (() => void) | null = null;
let unsubDictation: (() => void) | null = null;
let unsubLevel: (() => void) | null = null;
let hangUpAfterReply = false;
/** The bot hung up itself: its farewell is the last thing this call speaks. */
let botEndedCall = false;
let hangUpTimer: ReturnType<typeof setTimeout> | null = null;
/** Pending echo guard: the microphone stays shut until it fires. */
let guardTimer: ReturnType<typeof setTimeout> | null = null;
/** Whether dictation is running, so playback can leave it open instead of restarting it. */
let micOpen = false;
/** The caller cut the reply off: there is no tail left to wait out before listening. */
let bargedIn = false;
/** A turn is in flight: its reply must be spoken even if the mic reopened meanwhile. */
let awaitingReply = false;

function nowMs(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

function logTurnTimingIfReady() {
  if (!turnTiming || turnTiming.logged || turnTiming.firstAudioMs === undefined) return;
  turnTiming.logged = true;
  console.info("[call.timing]", {
    runId: turnTiming.runId ?? null,
    transcriptionMs: turnTiming.transcriptionMs,
    routerMs: turnTiming.routerMs ?? null,
    routerDecision: turnTiming.routerDecision ?? null,
    routerSource: turnTiming.routerSource ?? null,
    firstWordMs: turnTiming.firstWordMs ?? null,
    firstAudioMs: turnTiming.firstAudioMs,
  });
}

function clearSpeechQueue() {
  speechQueue.length = 0;
  speechQueueEpoch += 1;
  drainingSpeech = false;
}

function speakOptionsFor(item: QueuedSpeech) {
  return item.messageId ? { botId: item.botId, messageId: item.messageId } : { botId: item.botId };
}

function enqueueSpeech(item: QueuedSpeech) {
  if (!item.text.trim()) return;
  speechQueue.push(item);
  if (drainingSpeech) {
    if (speechQueue.length === 1) {
      speaker.prefetch?.(item.text, speakOptionsFor(item));
    }
    return;
  }
  void drainSpeechQueue();
}

async function drainSpeechQueue() {
  if (drainingSpeech) return;
  drainingSpeech = true;
  const epoch = speechQueueEpoch;
  try {
    while (speechQueue.length > 0 && speechQueueEpoch === epoch && state && !bargedIn) {
      const current = speechQueue.shift()!;
      const next = speechQueue[0];
      if (next) speaker.prefetch?.(next.text, speakOptionsFor(next));
      await speaker.speak(current.text, speakOptionsFor(current));
    }
  } finally {
    if (speechQueueEpoch === epoch) drainingSpeech = false;
  }
}

/** Stops playback, clears queued sentences, suppresses the interrupted run, and stops active server work. */
function interruptActiveReply() {
  clearSpeechQueue();
  const runToCancel = activeRunId ?? thread?.run?.id ?? null;
  if (runToCancel) {
    interruptedRunIds.add(runToCancel);
    speechStream.reset(runToCancel);
  }
  liveBotExchangeRunId = null;
  speaker.stop();
  if (state && runActive(thread)) {
    void rpc.threads.stop?.({ botId: state.botId })?.catch(() => undefined);
  }
}

/**
 * The caller talked over the reply: stop the audio and the rest of the reply, and keep the microphone on so what they
 * say is the next turn. The cut-off message never resumes, and the idle it emits does not reopen the mic.
 */
function cutIn() {
  if (state?.phase !== "speaking") return;
  bargedIn = true;
  interruptActiveReply();
  set({ phase: "listening", caption: "" });
  void openMic();
}
/** Counting down an interim phrase heard over the reply, before it counts as cutting in. */
const interim = createInterimBargeIn(cutIn);
/** The caller's voice rising over the reply, from the microphone's loudness: no transcript needed. */
const onset = createVoiceOnset({ onOnset: cutIn });
const watchers = new Set<() => void>();

export function subscribe(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function getSnapshot(): CallState | null {
  return state;
}

export function useCallSession(): CallState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function emit() {
  for (const watcher of [...watchers]) watcher();
}

function set(patch: Partial<CallState>) {
  if (!state) return;
  state = { ...state, ...patch };
  emit();
}

export function startCall(call: {
  botId: string;
  botName: string;
  botColor?: string;
  botAvatarSet?: BotAvatarSet;
  transcribe?: boolean;
  /** Show what the caller says while they talk, from partial transcriptions. */
  livePartials?: boolean;
  /** The bot called and the user picked up: no ringing, and the bot speaks first. */
  answered?: { callId: string; opening: string };
}): void {
  if (leaving) return;
  endCall();
  callId = call.answered?.callId ?? newClientId();
  transcribe = call.transcribe;
  livePartials = Boolean(call.livePartials);
  spokenMemory.clear();
  interim.clear();
  micOpen = false;
  bargedIn = false;
  awaitingReply = false;
  const speechRate = readSpeechRate(identity);
  speaker.setRate(speechRate);
  state = {
    botId: call.botId,
    botName: call.botName,
    botColor: call.botColor ?? "",
    botAvatarSet: call.botAvatarSet,
    connectedAt: null,
    phase: "ringing",
    muted: false,
    minimized: false,
    transcriptOpen: false,
    caption: "",
    heard: "",
    exchanges: [],
    speechRate,
  };
  unsubSpeech = speaker.subscribe((speech) => {
    if (!state || state.phase === "ringing") return;
    if (openingPending && speech.status === "idle") openingPending = false;
    if (speech.status === "speaking") {
      // A new reply: its own echo is learned again before the caller's voice can cut it.
      if (state.phase !== "speaking") onset.reset();
      bargedIn = false;
      if (turnTiming && turnTiming.firstAudioMs === undefined) {
        turnTiming.firstAudioMs = Math.max(0, Math.round(nowMs() - turnTiming.sentAt));
        logTurnTimingIfReady();
      }
      set({ phase: "speaking", caption: speech.caption ?? "" });
      // The mic stays open through playback so the caller can talk over the reply.
      void openMic();
    } else if (speech.status === "idle" && state.phase !== "listening" && !bargedIn) {
      if (drainingSpeech || speechQueue.length > 0) return;
      if (awaitingReply && runActive(thread) && !botEndedCall) {
        set({ phase: "thinking", caption: "" });
        return;
      }
      set({ caption: "" });
      guardThenListen();
    }
    if (speech.error) set({ caption: speech.error });
  });
  unsubDictation = dictation.subscribe((heard) => {
    if (!state) return;
    if (heard.status === "listening") {
      set({ heard: pendingSecretAsk(thread) ? "" : (heard.partial ?? heard.transcript) });
      watchInterim(heard.transcript);
    } else interim.clear();
    if (heard.error) {
      if (heard.status === "idle") micOpen = false;
      set({ caption: heard.error });
    }
  });
  unsubLevel = dictation.subscribeLevel((level) => {
    if (state?.phase === "speaking" && !state.muted) onset.hear(level);
  });
  watchThread(call.botId);
  emit();
  const ringing = new AbortController();
  pickup = ringing;
  const ringingCallId = callId;
  const opening = call.answered?.opening.trim() ?? "";
  void pickUp(ringing.signal, { ring: !call.answered }).then(() => {
    if (ringing.signal.aborted || !state || callId !== ringingCallId) return;
    pickup = null;
    if (!opening) {
      set({ phase: "listening", connectedAt: Date.now() });
      void listen();
      return;
    }
    // The bot opens the call; its speech ending hands the turn to the user.
    set({
      phase: "thinking",
      connectedAt: Date.now(),
      exchanges: [{ role: "bot", text: opening }],
    });
    spokenMemory.remember(opening);
    openingPending = true;
    void speaker.speak(opening, { botId: call.botId }).catch(() => {
      if (callId !== ringingCallId) return;
      openingPending = false;
      void listen();
    });
  });
}

export function endCall(): void {
  // A caller hang-up closes the call server-side, which files the marker and the wrap-up
  // run. The bot's own end_call already did that, so only tell the server when it did not.
  if (state && !botEndedCall) {
    const { botId, connectedAt } = state;
    const closingCallId = callId;
    const epoch = sessionEpoch;
    const durationSeconds =
      connectedAt === null ? undefined : Math.max(0, Math.round((Date.now() - connectedAt) / 1000));
    const closeServerCall = async () => {
      if (epoch !== sessionEpoch) return;
      await rpc.threads.endCall({
        botId,
        callId: closingCallId,
        ...(durationSeconds === undefined ? {} : { durationSeconds }),
      });
    };
    const closed = callSends.closeAfterSends(closingCallId, closeServerCall);
    hangUps.add(closed);
    void closed.then(() => hangUps.delete(closed));
  }
  dropCall();
}

/** Stops the call on this device only. */
function dropCall(): void {
  pickup?.abort();
  pickup = null;
  openingPending = false;
  feed?.controller.abort();
  feed = null;
  hangUpAfterReply = false;
  botEndedCall = false;
  if (hangUpTimer) clearTimeout(hangUpTimer);
  hangUpTimer = null;
  if (guardTimer) clearTimeout(guardTimer);
  guardTimer = null;
  interim.clear();
  micOpen = false;
  bargedIn = false;
  awaitingReply = false;
  clearSpeechQueue();
  speechStream.reset();
  interruptedRunIds.clear();
  fillerRunIds.clear();
  liveBotExchangeRunId = null;
  activeRunId = null;
  turnTiming = null;
  unsubSpeech?.();
  unsubDictation?.();
  unsubLevel?.();
  unsubSpeech = null;
  unsubDictation = null;
  unsubLevel = null;
  dictation.stop("cancel");
  speaker.stop();
  thread = null;
  spokenMessageIds.clear();
  spokenMemory.clear();
  if (state) {
    state = null;
    emit();
  }
}

/** Set once the session changed under this page; a pending sign-out then reloads instead. */
let sessionChangedHere = false;
export function sessionChangedUnderPage(): boolean {
  return sessionChangedHere;
}

/** The session is already gone: end the call without a hang-up the old user can no longer send. */
function endCallSignedOut(): void {
  sessionEpoch += 1;
  dropCall();
}

/**
 * The session changed under this page: end the call here, then load a fresh page so nothing
 * from the old session, such as a pending call start or a queued request, survives.
 */
function reloadForNewSession(): void {
  endCallSignedOut();
  // A sign-out still waiting to send must not send it with the new session's cookie.
  sessionChangedHere = true;
  // Already leaving, for example signing out: that page load is fresh too.
  if (leaving) return;
  leaving = true;
  window.location.reload();
}

/**
 * Hangs up while the session still exists, waiting at most `SIGN_OUT_HANG_UP_MS` for pending
 * sends and hang-ups. Hang-ups still queued after that are dropped: by the time they run, the
 * cookie they send may belong to no one or to another user. The page is left right after.
 */
export async function endCallBeforeSignOut(): Promise<void> {
  leaving = true;
  endCall();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(hangUps),
    new Promise((resolve) => {
      timer = setTimeout(resolve, SIGN_OUT_HANG_UP_MS);
    }),
  ]);
  clearTimeout(timer);
  sessionEpoch += 1;
}

/** The page is being left for a new session: nothing more may be sent for the old one. */
export function isLeavingSession(): boolean {
  return leaving;
}

/** A call belongs to the signed-in user: when that user changes or signs out, the page reloads. */
export function syncCallIdentity(userId: string | null): void {
  const previous = identity;
  if (previous === userId) return;
  identity = userId;
  speaker.setRate(readSpeechRate(userId));
  publishSignedInUser(userId);
  if (typeof previous === "string") reloadForNewSession();
  else if (userId !== null) watchOtherTabs();
}

/** This page signed out and leaves on its own: other tabs reload, this one does not. */
export function forgetSignedInUser(): void {
  identity = null;
  publishSignedInUser(null);
}

/**
 * Another tab signed out or confirmed another user: this tab's session lookup may stall or
 * still report the old user, so reload before anything runs with the other session's cookie.
 */
function watchOtherTabs(): void {
  if (watchingOtherTabs) return;
  watchingOtherTabs = true;
  getGlobalBroadcastChannel().subscribe((message) => {
    if (message.data?.trigger === "signout" && typeof identity === "string") reloadForNewSession();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== SIGNED_IN_USER_KEY || typeof identity !== "string") return;
    if (event.newValue !== identity) reloadForNewSession();
  });
}

function publishSignedInUser(userId: string | null): void {
  try {
    if (userId === null) localStorage.removeItem(SIGNED_IN_USER_KEY);
    else localStorage.setItem(SIGNED_IN_USER_KEY, userId);
  } catch {
    // No storage (private mode, tests): other tabs still see sign-outs from Better Auth.
  }
}

export function toggleMute(): void {
  if (!state) return;
  const muted = !state.muted;
  set({ muted });
  if (muted) {
    dictation.stop("cancel");
    micOpen = false;
    set({ heard: "" });
    return;
  }
  if (state.phase === "listening") void listen();
  else if (state.phase === "speaking") void openMic();
}

/** Plays replies at this speed from now on, and keeps it for the signed-in user. */
export function setSpeechRate(rate: SpeechRate): void {
  saveSpeechRate(identity, rate);
  speaker.setRate(rate);
  set({ speechRate: rate });
}

export function toggleTranscript(): void {
  if (!state) return;
  set({ transcriptOpen: !state.transcriptOpen });
}

export function setCallMinimized(minimized: boolean): void {
  if (!state) return;
  set({ minimized });
}

/** Handles call routing metadata emitted by the server without touching the chat transcript. */
function handleCallMetaEvent(event: ProductEvent) {
  const raw = event.payload.call;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const meta = raw as {
    decision?: unknown;
    source?: unknown;
    routerMs?: unknown;
    filler?: unknown;
  };
  if (turnTiming) {
    if (event.runId) turnTiming.runId = event.runId;
    if (typeof meta.routerMs === "number") turnTiming.routerMs = meta.routerMs;
    if (typeof meta.decision === "string") turnTiming.routerDecision = meta.decision;
    if (typeof meta.source === "string") turnTiming.routerSource = meta.source;
  }
  if (meta.filler !== true) return;
  if (!state || state.phase === "ringing" || openingPending || botEndedCall) return;
  const runKey = event.runId ?? "";
  if (!runKey || fillerRunIds.has(runKey) || interruptedRunIds.has(runKey)) return;
  fillerRunIds.add(runKey);
  activeRunId = runKey;
  const filler = t`One moment, let me check.`;
  spokenMemory.remember(filler);
  enqueueSpeech({ text: filler, botId: state.botId, runId: runKey });
}

/** Live feed for the bot on the call, independent of whichever thread is on screen. */
function watchThread(botId: string) {
  const controller = new AbortController();
  const avatarSource = newLogoAvatarActivitySource();
  const feedCallId = callId;
  let requestEpoch = 0;
  let acceptedEpoch = 0;
  const isCurrent = () =>
    feed?.controller === controller &&
    !controller.signal.aborted &&
    callId === feedCallId &&
    state?.botId === botId;
  const load = async () => {
    if (!isCurrent()) return null;
    const request = ++requestEpoch;
    const next = await rpc.threads.get({ botId }, { signal: controller.signal });
    if (!isCurrent()) return null;
    if (request < acceptedEpoch) return thread;
    if (thread?.threadId === next.threadId && thread.cursor > next.cursor) return thread;
    acceptedEpoch = request;
    webLogoAvatarActivity.reconcile(next);
    return commit(next);
  };
  // The subscription stops retrying on a 401 and a stalled session lookup may never route to
  // sign-in, so the call ends on any refused request. A session that expires mid-stream arrives
  // as an error inside an HTTP 200, which the response hook never sees: recheck it here too.
  const endOnUnauthorized = (error: unknown): never => {
    if (errorStatus(error) === 401 && isCurrent()) {
      recheckSessionOnUnauthorized(401);
      endCallSignedOut();
    }
    throw error;
  };
  const loadOrEnd = () => load().catch(endOnUnauthorized);
  feed = { controller, load: loadOrEnd };
  async function* endOnUnauthorizedEvents(events: AsyncIterable<ProductEvent>) {
    try {
      yield* events;
    } catch (error) {
      endOnUnauthorized(error);
    }
  }
  void runThreadSubscription({
    signal: controller.signal,
    loadInitial: loadOrEnd,
    loadHead: () =>
      rpc.threads.head({ botId }, { signal: controller.signal }).catch(endOnUnauthorized),
    refresh: loadOrEnd,
    currentSnapshot: () => thread,
    subscribe: async (cursor, signal) =>
      endOnUnauthorizedEvents(
        await openLogoAvatarActivityFeed(avatarSource, thread, cursor, signal, () =>
          rpc.threads.subscribe({ botId, cursor }, { signal }),
        ).catch(endOnUnauthorized),
      ),
    beforeEvent: (event) => webLogoAvatarActivity.apply(avatarSource, event),
    applyEvent: (event) => {
      if (isThreadSnapshotEvent(event)) commit(reduceThreadSnapshot(thread, event));
    },
    onEvent: (event) => {
      if (event.type === "thread.meta") {
        handleCallMetaEvent(event);
        return;
      }
      // The bot hung up: speak the farewell it wrote and stop there — the rest of its
      // work lands in the thread as chat, which the caller is no longer listening to.
      if (event.type !== "thread.call.ended" || event.payload.callId !== callId) return;
      if (botEndedCall) return;
      hangUpAfterReply = true;
      botEndedCall = true;
      if (hangUpTimer) clearTimeout(hangUpTimer);
      hangUpTimer = setTimeout(endCall, CALL_FAREWELL_TIMEOUT_MS);
      speakFarewell(event.payload);
    },
  });
}

/** The bot's own goodbye: the last thing this call says before the speaker goes idle. */
function speakFarewell(payload: Record<string, unknown>) {
  if (!state) return;
  const farewell = typeof payload.farewell === "string" ? payload.farewell.trim() : "";
  const messageId = typeof payload.messageId === "string" ? payload.messageId : undefined;
  if (messageId) spokenMessageIds.add(messageId);
  clearSpeechQueue();
  liveBotExchangeRunId = null;
  activeRunId = null;
  // Nothing to say: hang up instead of waiting out the fallback.
  if (!farewell) {
    endCall();
    return;
  }
  awaitingReply = false;
  set({ exchanges: [...state.exchanges, { role: "bot", text: farewell }], heard: "" });
  spokenMemory.remember(farewell);
  void speaker.speak(farewell, { botId: state.botId, messageId });
}

function commit(next: ThreadSnapshot | null) {
  if (!next) return null;
  thread = next;
  reactToThread();
  return next;
}

/** The tail of playback reaches the microphone after the audio element ends. */
function guardThenListen() {
  // Dictation ran right through playback: there is no shut mic to hold closed.
  if (micOpen) {
    void listen();
    return;
  }
  if (guardTimer) clearTimeout(guardTimer);
  guardTimer = setTimeout(() => {
    guardTimer = null;
    void listen();
  }, ECHO_GUARD_MS);
}

async function listen() {
  if (!state) return;
  // The caller said goodbye: every path back to listening hangs up instead.
  if (hangUpAfterReply) {
    endCall();
    return;
  }
  // A reply still playing owns the audio session; its idle event calls back here.
  if (speaker.isSpeaking() || drainingSpeech || speechQueue.length > 0) return;
  // A guard is already counting down the quiet gap; it calls back here when it ends.
  if (guardTimer) return;
  set({ phase: "listening", heard: "" });
  speaker.stop();
  if (state.muted || pendingSecretAsk(thread)) {
    dictation.stop("cancel");
    micOpen = false;
    return;
  }
  await openMic();
}

/** Starts dictation unless it is already running, muted, or waiting on a typed secret. */
async function openMic() {
  if (!state || micOpen || state.muted || pendingSecretAsk(thread)) return;
  micOpen = true;
  try {
    await dictation.listen({
      mode: "endpoint",
      endpointMs: CALL_ENDPOINT_MS,
      transcribe,
      // Only while the caller has the turn: over a reply, a partial would be the bot's own echo.
      ...(livePartials ? { partials: () => state?.phase === "listening" } : {}),
      onFinal: (text) => void handleTranscript(text),
    });
  } catch (error) {
    micOpen = false;
    reportClientError(error, "voice.microphone");
    set({ caption: errorText(error, t`Microphone failed`) });
  }
}

async function handleTranscript(text: string) {
  if (!state) return;
  // Dictation stopped itself to deliver this final.
  micOpen = false;
  if (!text.trim()) {
    void listen();
    return;
  }
  if (state.phase === "speaking") {
    if (!isCallBargeIn(text)) {
      set({ heard: "" });
      void openMic();
      return;
    }
    // The caller talked over the reply: cut the audio, and never resume that message.
    bargedIn = true;
    interruptActiveReply();
    set({ phase: "thinking", caption: "" });
  }
  dictation.stop("submit");
  // The microphone caught the reply, not the caller: drop it and keep listening.
  if (spokenMemory.isEcho(text)) {
    set({ heard: "" });
    void listen();
    return;
  }
  if (pendingSecretAsk(thread)) {
    set({ heard: "", caption: t`Hang up, then enter the code on screen.` });
    return;
  }
  const { botId, exchanges } = state;
  const askId = latestAskId(thread);
  const askMessage = thread?.messages.find((message) => message.id === askId);
  // Captured now: a call started while this is in flight must not re-attach the new feed
  // or commit this turn onto it. The same bot can be called again, so the bot id is not enough.
  const callFeed = feed;
  const turnCallId = callId;
  const closing = isFarewell(text);
  awaitingReply = true;
  liveBotExchangeRunId = null;
  activeRunId = null;
  turnTiming = {
    sentAt: nowMs(),
    transcriptionMs: dictation.lastTranscriptionMs ?? null,
    logged: false,
  };
  set({ heard: text, phase: "thinking", exchanges: [...exchanges, { role: "user", text }] });
  if (closing) {
    hangUpAfterReply = true;
    // A second goodbye replaces this timer. Clear the previous one or it can
    // end the next call after this one has already hung up.
    if (hangUpTimer) clearTimeout(hangUpTimer);
    hangUpTimer = setTimeout(endCall, CALL_FAREWELL_TIMEOUT_MS);
  }
  let releasePendingSend: () => void = () => undefined;
  try {
    const clientNonce = callClientNonce(turnCallId);
    const sendRequest = askMessage
      ? rpc.threads.answer({
          botId,
          runId: askMessage.runId ?? "",
          messageId: askMessage.id,
          answer: spokenDecision(text) ?? text,
          clientNonce,
        })
      : runActive(thread)
        ? rpc.threads.followUp({ botId, text, clientNonce, source: "call" })
        : rpc.threads.send({ botId, clientNonce, text, source: "call" });
    releasePendingSend = callSends.track(turnCallId, sendRequest);
    await sendRequest;
  } catch (error) {
    if (!state || state.botId !== botId || callId !== turnCallId) return;
    awaitingReply = false;
    set({ caption: errorText(error, t`Could not send that`) });
    void listen();
    return;
  } finally {
    releasePendingSend();
  }
  if (!state || state.botId !== botId || callId !== turnCallId) return;
  try {
    await callFeed?.load();
  } catch (error) {
    if (!state || state.botId !== botId || callId !== turnCallId) return;
    awaitingReply = false;
    set({ caption: errorText(error, t`Could not send that`) });
    void listen();
  }
}

/**
 * Interim results are the only signal that arrives while the caller is still talking.
 * A qualifying phrase that stands for INTERIM_BARGE_IN_MS stops the audio at once; the
 * dictation session keeps running, so its silence window finishes the utterance and
 * handleTranscript sends it as the next turn.
 */
function watchInterim(text: string) {
  if (state?.phase !== "speaking") return;
  interim.hear(text);
}

function upsertBotExchange(runKey: string, text: string, finalized: boolean) {
  if (!state) return;
  const exchanges = [...state.exchanges];
  if (liveBotExchangeRunId === runKey && exchanges.at(-1)?.role === "bot") {
    exchanges[exchanges.length - 1] = { role: "bot", text };
  } else {
    exchanges.push({ role: "bot", text });
  }
  liveBotExchangeRunId = finalized ? null : runKey;
  set({ exchanges, heard: "" });
}

/**
 * Speak each complete sentence as the reply streams in, then flush any unspoken tail
 * once the run finishes. Never speaks tool activity or replays an interrupted reply.
 */
function reactToThread() {
  // Nothing is spoken before the call picks up, or over the bot's opening.
  if (!state || state.phase === "ringing" || openingPending) return;
  // The bot already said goodbye: neither its marker nor the work it files after it is spoken.
  if (botEndedCall) return;
  if (pendingSecretAsk(thread)) {
    dictation.stop("cancel");
    micOpen = false;
    set({ heard: "" });
  }
  // A turn sent back to listening mid-flight must not drop the reply it is waiting for.
  if (state.phase === "listening" && !awaitingReply) return;
  const { botId } = state;
  const messages = thread?.messages ?? [];
  const lastBot = [...messages].reverse().find((message) => message.role === "bot");
  if (!lastBot) return;
  const runKey = lastBot.runId ?? lastBot.id;
  if (lastBot.runId && interruptedRunIds.has(lastBot.runId)) {
    spokenMessageIds.add(lastBot.id);
    return;
  }

  // Stream complete sentences while the run is still active (ignoring tool activity blocks).
  if (lastBot.id.startsWith("progress:") && !replyFinished(lastBot)) {
    const streamed = lastBot.blocks
      .filter(
        (block): block is Extract<ThreadMessage["blocks"][number], { kind: "progress" }> =>
          block.kind === "progress" && !block.activity,
      )
      .map((block) => block.text)
      .join("\n");
    if (!streamed.trim()) return;
    if (turnTiming && turnTiming.firstWordMs === undefined) {
      turnTiming.runId ??= lastBot.runId;
      turnTiming.firstWordMs = Math.max(0, Math.round(nowMs() - turnTiming.sentAt));
    }
    const ready = speechStream.pushDelta(runKey, streamed);
    if (ready.length === 0) return;
    activeRunId = runKey;
    upsertBotExchange(runKey, streamed.trim(), false);
    for (const sentence of ready) {
      spokenMemory.remember(sentence);
      enqueueSpeech({ text: sentence, botId, messageId: lastBot.id, runId: runKey });
    }
    return;
  }

  if (!spokenMessageIds.has(lastBot.id) && replyFinished(lastBot)) {
    const text = speechFromBlocks(lastBot.blocks);
    const ask = lastBot.blocks.find((block) => block.kind === "ask" && block.status !== "answered");
    const secretAsk = ask && isSecretAskBlock(ask);
    if (text) {
      if (turnTiming && turnTiming.firstWordMs === undefined) {
        turnTiming.runId ??= lastBot.runId;
        turnTiming.firstWordMs = Math.max(0, Math.round(nowMs() - turnTiming.sentAt));
      }
      // Never spoken again, interrupted or not.
      spokenMessageIds.add(lastBot.id);
      awaitingReply = false;
      activeRunId = runKey;
      upsertBotExchange(runKey, text, true);
      spokenMemory.remember(text);
      const fullSpoken = secretAsk
        ? `${text}. ${t`Hang up first, then enter the code on screen.`}`
        : ask
          ? `${text}. ${t`Say yes or no, or answer in a sentence.`}`
          : text;
      const streamedEarlier = speechStream.hasEmitted(runKey);
      const remaining = streamedEarlier ? speechStream.finish(runKey, fullSpoken) : [fullSpoken];
      if (!streamedEarlier) speechStream.reset(runKey);
      for (const utterance of remaining) {
        enqueueSpeech({ text: utterance, botId, messageId: lastBot.id, runId: runKey });
      }
      if (
        remaining.length === 0 &&
        !drainingSpeech &&
        speechQueue.length === 0 &&
        !speaker.isSpeaking() &&
        state.phase !== "listening" &&
        !bargedIn
      ) {
        guardThenListen();
      }
      return;
    }
    if (!runActive(thread)) {
      spokenMessageIds.add(lastBot.id);
      awaitingReply = false;
      speechStream.reset(runKey);
      void listen();
    }
  }
}

/**
 * A reply is only whole once its own run stopped. Speaking a message the run is
 * still streaming clips it, and later updates of the same id never get a turn.
 */
function replyFinished(message: ThreadMessage) {
  const run = thread?.run;
  if (!run) return true;
  if (message.runId && message.runId !== run.id) return true;
  return !RUN_ACTIVE.includes(run.status);
}

function runActive(snapshot: ThreadSnapshot | null) {
  return Boolean(snapshot?.run && RUN_ACTIVE.includes(snapshot.run.status));
}

function pendingSecretAsk(snapshot: ThreadSnapshot | null) {
  const askId = latestAskId(snapshot);
  const askMessage = snapshot?.messages.find((message) => message.id === askId);
  return Boolean(
    askMessage?.blocks.some(
      (block) => block.kind === "ask" && isSecretAskBlock(block) && block.status !== "answered",
    ),
  );
}

function latestAskId(snapshot: ThreadSnapshot | null): string | null {
  if (snapshot?.run?.status !== "waiting_input") return null;
  for (let index = snapshot.messages.length - 1; index >= 0; index -= 1) {
    const message = snapshot.messages[index];
    if (message?.runId !== snapshot.run.id) continue;
    if (message.blocks.some((block) => block.kind === "ask" && block.status !== "answered")) {
      return message.id;
    }
  }
  return null;
}
