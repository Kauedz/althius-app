/*
 * Adapted from OpenMausBot (https://github.com/openmaus/openmausbot)
 * Files: server/computer-frames.ts, server/screen-frame-source.ts, server/screen-frame-gate.ts
 * Commit: 5e7c989fa81d7a931b1741686bfda1c79ae2f7a0
 * License: Apache-2.0
 */

import { createHash } from "node:crypto";
import type { ScreenComputerStatus, TeamMapWorkStatus } from "@althius/contracts";

export const FRAMES_PER_SEC = 4;
export const MAX_CONCURRENT_FRAMES = 3;
export const WORKING_CAPTURE_MS = 4_000;
export const IDLE_CAPTURE_MS = 30_000;
export const WATCHDOG_MS = 6_000;
export const TURN_FRAME_TTL_MS = 10_000;
export const BACKOFF_BASE_MS = 5_000;
export const BACKOFF_MAX_MS = 120_000;
const MAX_TURN_FRAMES = 200;

export interface TurnFrameRecord {
  botId: string;
  mimeType: string;
  data: string;
  hash: string;
  capturedAtMs: number;
}

const turnFrames = new Map<string, TurnFrameRecord>();

export function screenFrameHash(dataBase64: string): string {
  return createHash("sha256").update(dataBase64).digest("hex").slice(0, 16);
}

export function settledFrameIsNews(prevHash: string | null | undefined, nextHash: string): boolean {
  return !prevHash || prevHash !== nextHash;
}

export function rememberTurnFrame(
  input: { botId: string; mimeType: string; data: string; capturedAtMs?: number },
  nowMs = input.capturedAtMs ?? Date.now(),
): TurnFrameRecord | null {
  if (!input.data) return null;
  const hash = screenFrameHash(input.data);
  const record: TurnFrameRecord = {
    botId: input.botId,
    mimeType: input.mimeType || "image/png",
    data: input.data,
    hash,
    capturedAtMs: nowMs,
  };
  if (turnFrames.has(input.botId)) {
    turnFrames.delete(input.botId);
  }
  turnFrames.set(input.botId, record);
  while (turnFrames.size > MAX_TURN_FRAMES) {
    const oldestKey = turnFrames.keys().next().value;
    if (oldestKey === undefined) break;
    turnFrames.delete(oldestKey);
  }
  return record;
}

export function getRecentTurnFrame(
  botId: string,
  nowMs = Date.now(),
  maxAgeMs = TURN_FRAME_TTL_MS,
): TurnFrameRecord | null {
  const entry = turnFrames.get(botId);
  if (!entry) return null;
  if (nowMs - entry.capturedAtMs > maxAgeMs) return null;
  return entry;
}

export function clearTurnFrames(): void {
  turnFrames.clear();
}

export function toScreenComputerStatus(params: {
  computerState: string | null | undefined;
  workStatus: TeamMapWorkStatus;
  hasProviderRef: boolean;
  consecutiveFailures?: number;
}): ScreenComputerStatus {
  if (params.consecutiveFailures && params.consecutiveFailures > 0) return "problem";
  if (
    !params.computerState ||
    params.computerState === "stopped" ||
    params.computerState === "none"
  ) {
    return "off";
  }
  if (params.computerState === "sleeping") return "asleep";
  if (params.computerState === "booting" || params.computerState === "starting") return "starting";
  if (params.computerState === "error" || params.computerState === "failed") return "problem";
  if (params.computerState === "running") {
    if (!params.hasProviderRef) return "problem";
    return params.workStatus === "working" ? "working" : "idle";
  }
  return "off";
}

export interface ScreenFrameTarget {
  spaceId: string;
  botId: string;
  computerId: string;
  providerKey: string;
  workStatus: TeamMapWorkStatus;
  computerState: string;
  hasProviderRef: boolean;
  heldForTakeover: boolean;
  capture: () => Promise<{ mimeType: string; data: string } | null>;
}

export interface ScreenFrameSnapshot {
  botId: string;
  computerId: string;
  computerStatus: ScreenComputerStatus;
  heldForTakeover: boolean;
  frameDataUrl: string | null;
  frameHash: string | null;
  unchanged: boolean;
  capturedAt: string | null;
  fromTurn: boolean;
  stale: boolean;
}

export interface ScreenFramesClock {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (handle: ReturnType<typeof setTimeout>) => void;
}

const DEFAULT_CLOCK: ScreenFramesClock = {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle),
};

interface ScheduledTargetState {
  key: string;
  target: ScreenFrameTarget;
  watchUntilMs: number;
  nextCaptureAtMs: number;
  failures: number;
  inFlight: boolean;
  frameHash: string | null;
  frameDataUrl: string | null;
  capturedAtMs: number | null;
  fromTurn: boolean;
}

function toDataUrl(mimeType: string, data: string): string {
  return data.startsWith("data:") ? data : `data:${mimeType};base64,${data}`;
}

export class ProviderScreenFramesScheduler {
  private readonly clock: ScreenFramesClock;
  private readonly formatFrame?: (frame: {
    mimeType: string;
    data: string;
  }) => Promise<{ mimeType: string; data: string }>;
  private readonly targets = new Map<string, ScheduledTargetState>();
  private tokens: number = FRAMES_PER_SEC;
  private lastRefillMs: number;
  private activeCount = 0;
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options?: {
    clock?: ScreenFramesClock;
    formatFrame?: (frame: {
      mimeType: string;
      data: string;
    }) => Promise<{ mimeType: string; data: string }>;
  }) {
    this.clock = options?.clock ?? DEFAULT_CLOCK;
    this.formatFrame = options?.formatFrame;
    this.lastRefillMs = this.clock.now();
  }

  private refillTokens(nowMs: number): void {
    const elapsed = Math.max(0, nowMs - this.lastRefillMs);
    if (elapsed === 0) return;
    this.tokens = Math.min(FRAMES_PER_SEC, this.tokens + (elapsed * FRAMES_PER_SEC) / 1_000);
    this.lastRefillMs = nowMs;
  }

  private canCapture(entry: ScheduledTargetState, nowMs: number): boolean {
    if (this.disposed) return false;
    if (entry.inFlight) return false;
    if (nowMs >= entry.watchUntilMs) return false;
    if (entry.target.heldForTakeover) return false;
    if (entry.target.computerState !== "running" || !entry.target.hasProviderRef) return false;
    return true;
  }

  private scheduleNextPump(): void {
    if (this.disposed) return;
    if (this.pumpTimer !== null) {
      this.clock.clearTimer(this.pumpTimer);
      this.pumpTimer = null;
    }
    const nowMs = this.clock.now();
    let earliestMs: number | null = null;
    for (const entry of this.targets.values()) {
      if (!this.canCapture(entry, nowMs)) continue;
      const readyAt =
        this.activeCount >= MAX_CONCURRENT_FRAMES
          ? Number.POSITIVE_INFINITY
          : this.tokens >= 1
            ? entry.nextCaptureAtMs
            : Math.max(
                entry.nextCaptureAtMs,
                nowMs + Math.ceil(((1 - this.tokens) * 1_000) / FRAMES_PER_SEC),
              );
      if (Number.isFinite(readyAt) && (earliestMs === null || readyAt < earliestMs)) {
        earliestMs = readyAt;
      }
    }
    if (earliestMs === null) return;
    const delayMs = Math.max(0, earliestMs - nowMs);
    this.pumpTimer = this.clock.setTimer(() => {
      this.pumpTimer = null;
      void this.tick();
    }, delayMs);
  }

  async tick(): Promise<number> {
    if (this.disposed) return 0;
    const nowMs = this.clock.now();
    this.refillTokens(nowMs);
    const launches: Promise<void>[] = [];

    for (const entry of this.targets.values()) {
      if (nowMs >= entry.watchUntilMs) continue;
      if (!this.canCapture(entry, nowMs)) continue;
      if (entry.nextCaptureAtMs > nowMs) continue;
      if (this.activeCount >= MAX_CONCURRENT_FRAMES) break;
      if (this.tokens < 1) break;

      this.tokens -= 1;
      this.activeCount += 1;
      entry.inFlight = true;

      const task = this.runCapture(entry, nowMs).finally(() => {
        entry.inFlight = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
        this.scheduleNextPump();
      });
      launches.push(task);
    }

    if (launches.length > 0) {
      await Promise.allSettled(launches);
    }
    this.scheduleNextPump();
    return launches.length;
  }

  private async runCapture(entry: ScheduledTargetState, startedAtMs: number): Promise<void> {
    const cadenceMs = entry.target.workStatus === "working" ? WORKING_CAPTURE_MS : IDLE_CAPTURE_MS;
    try {
      const raw = await entry.target.capture();
      if (this.disposed || entry.target.heldForTakeover) return;
      const doneAtMs = this.clock.now();
      entry.failures = 0;
      entry.nextCaptureAtMs = doneAtMs + cadenceMs;
      if (!raw?.data) return;

      const formatted = this.formatFrame ? await this.formatFrame(raw) : raw;
      const nextHash = screenFrameHash(formatted.data);
      if (settledFrameIsNews(entry.frameHash, nextHash)) {
        entry.frameHash = nextHash;
        entry.frameDataUrl = toDataUrl(formatted.mimeType, formatted.data);
      }
      entry.capturedAtMs = doneAtMs;
      entry.fromTurn = false;
    } catch {
      const doneAtMs = Math.max(startedAtMs, this.clock.now());
      entry.failures += 1;
      const backoff = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (entry.failures - 1));
      entry.nextCaptureAtMs = doneAtMs + Math.max(cadenceMs, backoff);
    }
  }

  observeTargets(
    targets: ScreenFrameTarget[],
    knownHashes: Record<string, string> = {},
  ): ScreenFrameSnapshot[] {
    const nowMs = this.clock.now();
    const results: ScreenFrameSnapshot[] = [];

    for (const target of targets) {
      const key = `${target.spaceId}:${target.botId}`;
      let entry = this.targets.get(key);
      if (!entry) {
        entry = {
          key,
          target,
          watchUntilMs: nowMs + WATCHDOG_MS,
          nextCaptureAtMs: nowMs,
          failures: 0,
          inFlight: false,
          frameHash: null,
          frameDataUrl: null,
          capturedAtMs: null,
          fromTurn: false,
        };
        this.targets.set(key, entry);
      } else {
        entry.target = target;
        entry.watchUntilMs = nowMs + WATCHDOG_MS;
        if (target.computerState !== "running" || target.heldForTakeover) {
          entry.failures = 0;
        }
      }

      if (!target.heldForTakeover && target.computerState === "running") {
        const turnFrame = getRecentTurnFrame(target.botId, nowMs);
        if (
          turnFrame &&
          (entry.capturedAtMs === null || turnFrame.capturedAtMs > entry.capturedAtMs)
        ) {
          if (settledFrameIsNews(entry.frameHash, turnFrame.hash)) {
            entry.frameHash = turnFrame.hash;
            entry.frameDataUrl = toDataUrl(turnFrame.mimeType, turnFrame.data);
          }
          entry.capturedAtMs = turnFrame.capturedAtMs;
          entry.fromTurn = true;
          const cadenceMs = target.workStatus === "working" ? WORKING_CAPTURE_MS : IDLE_CAPTURE_MS;
          entry.nextCaptureAtMs = Math.max(
            entry.nextCaptureAtMs,
            turnFrame.capturedAtMs + cadenceMs,
          );
        }
      }

      const status = toScreenComputerStatus({
        computerState: target.computerState,
        workStatus: target.workStatus,
        hasProviderRef: target.hasProviderRef,
        consecutiveFailures: entry.failures,
      });

      if (target.heldForTakeover || status === "asleep" || status === "off") {
        results.push({
          botId: target.botId,
          computerId: target.computerId,
          computerStatus: status,
          heldForTakeover: target.heldForTakeover,
          frameDataUrl: null,
          frameHash: null,
          unchanged: false,
          capturedAt: null,
          fromTurn: false,
          stale: false,
        });
        continue;
      }

      const clientHash = knownHashes[target.botId];
      const unchanged = Boolean(clientHash && entry.frameHash && clientHash === entry.frameHash);
      results.push({
        botId: target.botId,
        computerId: target.computerId,
        computerStatus: status,
        heldForTakeover: false,
        frameDataUrl: unchanged ? null : entry.frameDataUrl,
        frameHash: entry.frameHash,
        unchanged,
        capturedAt: entry.capturedAtMs !== null ? new Date(entry.capturedAtMs).toISOString() : null,
        fromTurn: entry.fromTurn,
        stale: entry.failures > 0,
      });
    }

    this.scheduleNextPump();
    return results;
  }

  getActiveWatchCount(nowMs = this.clock.now()): number {
    let count = 0;
    for (const entry of this.targets.values()) {
      if (nowMs < entry.watchUntilMs) count += 1;
    }
    return count;
  }

  getDebugState(spaceId: string, botId: string) {
    return this.targets.get(`${spaceId}:${botId}`) ?? null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.pumpTimer !== null) {
      this.clock.clearTimer(this.pumpTimer);
      this.pumpTimer = null;
    }
    this.targets.clear();
  }
}

/** Maintains independent schedulers per sandbox provider so unrelated providers never block each other. */
export class ScreenFramesCoordinator {
  private readonly providers = new Map<string, ProviderScreenFramesScheduler>();
  private readonly clock?: ScreenFramesClock;
  private readonly formatFrame?: (frame: {
    mimeType: string;
    data: string;
  }) => Promise<{ mimeType: string; data: string }>;

  constructor(options?: {
    clock?: ScreenFramesClock;
    formatFrame?: (frame: {
      mimeType: string;
      data: string;
    }) => Promise<{ mimeType: string; data: string }>;
  }) {
    this.clock = options?.clock;
    this.formatFrame = options?.formatFrame;
  }

  schedulerFor(providerKey: string): ProviderScreenFramesScheduler {
    const key = providerKey || "default";
    let scheduler = this.providers.get(key);
    if (!scheduler) {
      scheduler = new ProviderScreenFramesScheduler({
        clock: this.clock,
        formatFrame: this.formatFrame,
      });
      this.providers.set(key, scheduler);
    }
    return scheduler;
  }

  observe(
    targets: ScreenFrameTarget[],
    knownHashes: Record<string, string> = {},
  ): Map<string, ScreenFrameSnapshot> {
    const byProvider = new Map<string, ScreenFrameTarget[]>();
    for (const target of targets) {
      const list = byProvider.get(target.providerKey) ?? [];
      list.push(target);
      byProvider.set(target.providerKey, list);
    }
    const output = new Map<string, ScreenFrameSnapshot>();
    for (const [providerKey, group] of byProvider) {
      const snapshots = this.schedulerFor(providerKey).observeTargets(group, knownHashes);
      for (const snap of snapshots) {
        output.set(snap.botId, snap);
      }
    }
    return output;
  }

  async tickAll(): Promise<number> {
    const counts = await Promise.all([...this.providers.values()].map((s) => s.tick()));
    return counts.reduce((sum, n) => sum + n, 0);
  }

  dispose(): void {
    for (const scheduler of this.providers.values()) {
      scheduler.dispose();
    }
    this.providers.clear();
  }
}
