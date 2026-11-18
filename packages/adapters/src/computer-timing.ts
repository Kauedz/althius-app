import { getLogger } from "@althius/logging";

export type ComputerTimingStep = "ensure" | "run" | "observe" | "act_total" | "cold_start";

export interface ComputerTimingMeta {
  provider?: string;
  computerId?: string;
  actionsPerCall?: number;
  roundtripsPerStep?: number;
  frameBytes?: number;
  frameMime?: string;
}

export interface ComputerTimingHandle {
  finish(extra?: Partial<ComputerTimingMeta> & { ok?: boolean }): void;
}

export interface TimeComputerStepOptions<T> {
  enabled?: boolean;
  now?: () => number;
  extract?: (result: T) => Partial<ComputerTimingMeta> | undefined;
}

export function isComputerTimingEnabled(
  source: { COMPUTER_TIMING_ENABLED?: string } = process.env,
): boolean {
  return source.COMPUTER_TIMING_ENABLED === "true";
}

function emitTiming(
  step: ComputerTimingStep,
  durationMs: number,
  meta: ComputerTimingMeta,
  ok: boolean,
): void {
  const payload: Record<string, unknown> = {
    step,
    durationMs,
    ok,
    "computer.step_ms": durationMs,
    ...(meta.provider !== undefined ? { provider: meta.provider } : {}),
    ...(meta.computerId !== undefined ? { "computer.id": meta.computerId } : {}),
    ...(meta.frameBytes !== undefined ? { "computer.frame_bytes": meta.frameBytes } : {}),
    ...(meta.frameMime !== undefined ? { "computer.frame_mime": meta.frameMime } : {}),
    ...(meta.actionsPerCall !== undefined
      ? { "computer.actions_per_call": meta.actionsPerCall }
      : {}),
    ...(meta.roundtripsPerStep !== undefined
      ? { "computer.roundtrips_per_step": meta.roundtripsPerStep }
      : {}),
  };
  getLogger().info("computer.step_ms", payload);
}

/**
 * Starts a step timer only when `COMPUTER_TIMING_ENABLED=true`.
 * Returns null without touching the clock when disabled so hot paths pay zero overhead.
 */
export function startComputerStepTimer(
  step: ComputerTimingStep,
  baseMeta: ComputerTimingMeta,
  options?: { enabled?: boolean; now?: () => number },
): ComputerTimingHandle | null {
  const enabled = options?.enabled ?? isComputerTimingEnabled();
  if (!enabled) return null;
  const now = options?.now ?? (() => Date.now());
  const startedAt = now();
  let settled = false;
  return {
    finish(extra) {
      if (settled) return;
      settled = true;
      const durationMs = Math.max(0, Math.round(now() - startedAt));
      const { ok = true, ...overrides } = extra ?? {};
      emitTiming(step, durationMs, { ...baseMeta, ...overrides }, ok);
    },
  };
}

/** Measures an async computer step cleanly behind `COMPUTER_TIMING_ENABLED`. */
export async function timeComputerStep<T>(
  step: ComputerTimingStep,
  meta: ComputerTimingMeta,
  fn: () => Promise<T>,
  options?: TimeComputerStepOptions<T>,
): Promise<T> {
  const timer = startComputerStepTimer(step, meta, options);
  if (!timer) return fn();

  let result: T | undefined;
  let ok = true;
  try {
    result = await fn();
    return result;
  } catch (error) {
    ok = false;
    throw error;
  } finally {
    const extra = ok && result !== undefined && options?.extract ? options.extract(result) : {};
    timer.finish({ ...extra, ok });
  }
}
