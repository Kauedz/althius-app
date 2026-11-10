import type { LimitHit, QueueSequence, SendCategory } from "./sequence-queue.js";
import { planSenderQueue, zonedInstant } from "./sequence-queue.js";
import { localClock } from "./sequence-schedule.js";

export interface LoadProjection {
  /** First and last planned send of the candidate; null when none could be placed. */
  firstSendAt: Date | null;
  lastSendAt: Date | null;
  /** Steps of OTHER sequences that would go later because of the candidate. */
  pushed: Array<{ stepId: string; sequenceId: string; days: number }>;
  /** Limits that hold something back only because of the candidate. */
  limitHits: LimitHit[];
}

export interface LoadInput {
  now: Date;
  /** The active sequences of the sender, as the planner takes them. */
  sequences: QueueSequence[];
  history: Array<{ at: Date; category: SendCategory }>;
  /** The sequence being considered, with its own `approvedAt` as the day it would start. */
  candidate: QueueSequence;
}

const DAY_MS = 86_400_000;

export function projectCandidate(input: LoadInput): LoadProjection {
  const { now, sequences, history, candidate } = input;

  const base = planSenderQueue({ now, sequences, history });
  const withResult = planSenderQueue({
    now,
    sequences: [...sequences, candidate],
    history,
  });

  const stepToSequence = new Map<string, string>();
  for (const seq of sequences) {
    for (const step of seq.steps) {
      stepToSequence.set(step.id, seq.id);
    }
  }

  const candidateStepIds = new Set(candidate.steps.map((s) => s.id));
  const pushed: Array<{ stepId: string; sequenceId: string; days: number }> = [];

  for (const [stepId, baseStep] of base.steps) {
    if (candidateStepIds.has(stepId)) continue;
    if (!baseStep.scheduledAt) continue;

    const withStep = withResult.steps.get(stepId);
    if (withStep?.scheduledAt && withStep.scheduledAt.getTime() > baseStep.scheduledAt.getTime()) {
      const diffMs = withStep.scheduledAt.getTime() - baseStep.scheduledAt.getTime();
      const days = Math.ceil(diffMs / DAY_MS);
      const sequenceId = stepToSequence.get(stepId) ?? "";
      pushed.push({ stepId, sequenceId, days });
    }
  }

  const baseHitKeys = new Set(base.limitHits.map((h) => `${h.category}:${h.scope}:${h.day}`));
  const limitHits = withResult.limitHits.filter(
    (h) => !baseHitKeys.has(`${h.category}:${h.scope}:${h.day}`),
  );

  let firstSendAt: Date | null = null;
  let lastSendAt: Date | null = null;

  for (const step of candidate.steps) {
    const planned = withResult.steps.get(step.id);
    if (planned?.scheduledAt) {
      if (!firstSendAt || planned.scheduledAt.getTime() < firstSendAt.getTime()) {
        firstSendAt = planned.scheduledAt;
      }
      if (!lastSendAt || planned.scheduledAt.getTime() > lastSendAt.getTime()) {
        lastSendAt = planned.scheduledAt;
      }
    }
  }

  return {
    firstSendAt,
    lastSendAt,
    pushed,
    limitHits,
  };
}

/**
 * The earliest start, from now up to `maxDaysAhead` days (default 21), at which the candidate moves no step of
 * another sequence and trips no limit. When no day is clean, the day with the fewest pushed steps (earliest on a tie).
 */
export function bestStart(input: LoadInput & { maxDaysAhead?: number }): {
  startAt: Date;
  dayOffset: number;
  projection: LoadProjection;
} {
  const maxDaysAhead = input.maxDaysAhead ?? 21;
  const { now, candidate } = input;
  const tz = candidate.schedule.timezone;

  let best: {
    startAt: Date;
    dayOffset: number;
    projection: LoadProjection;
  } | null = null;

  for (let dayOffset = 0; dayOffset <= maxDaysAhead; dayOffset++) {
    let startAt: Date;
    if (dayOffset === 0) {
      startAt = now;
    } else {
      const targetDate = new Date(now.getTime() + dayOffset * DAY_MS);
      const day = localClock(targetDate, tz).day;
      startAt = zonedInstant(tz, day, candidate.schedule.windowStart);
    }

    const projection = projectCandidate({
      ...input,
      candidate: { ...candidate, approvedAt: startAt },
    });

    if (projection.pushed.length === 0 && projection.limitHits.length === 0) {
      return { startAt, dayOffset, projection };
    }

    if (!best || projection.pushed.length < best.projection.pushed.length) {
      best = { startAt, dayOffset, projection };
    }
  }

  return best!;
}
