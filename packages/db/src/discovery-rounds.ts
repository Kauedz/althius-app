import type {
  CreateRound,
  DiscoveryCriteria,
  Round,
  RoundFrequency,
  RoundRunStatus,
  RoundStats,
  UpdateRoundInput,
} from "@althius/contracts";
import {
  DiscoveryCriteriaSchema,
  nextRunAfter,
  ROUND_FREQUENCIES,
  ROUND_RUN_STATUSES,
  RoundStatsSchema,
} from "@althius/contracts";
import type { PrismaClient, DiscoveryRound as RoundRow } from "./client.js";
import { Prisma } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "discoveryRound">;

/** A worker holds a round this long while it runs it; a crashed worker's hold simply runs out. */
export const ROUND_LEASE_MS = 10 * 60 * 1000;

const frequencyOf = (value: string): RoundFrequency =>
  ROUND_FREQUENCIES.find((frequency) => frequency === value) ?? "manual";

export function toRoundDto(row: RoundRow): Round {
  const criteria = DiscoveryCriteriaSchema.safeParse(row.criteria);
  return {
    id: row.id,
    name: row.name,
    // A row whose criteria no longer parse is shown with an empty search: it cannot run, and says so.
    criteria: criteria.success ? criteria.data : { country: "BR" },
    frequency: frequencyOf(row.frequency),
    maxResults: row.maxResults,
    enabled: row.enabled,
    costCapBrlCents: row.costCapBrlCents ?? null,
    nextRunAt: row.nextRunAt ? row.nextRunAt.toISOString() : null,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastRunStatus: ROUND_RUN_STATUSES.find((status) => status === row.lastRunStatus) ?? null,
    lastRunFound: row.lastRunFound,
    lastRunStats: RoundStatsSchema.safeParse(row.lastRunStats).data ?? null,
    runRequested: row.runRequestedAt !== null,
    // The worker's hold is what tells a search under way from one still waiting its turn.
    running:
      row.runRequestedAt !== null &&
      Boolean(row.leaseUntil) &&
      (row.leaseUntil as Date).getTime() > Date.now(),
    createdByBotId: row.createdByBotId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function listRoundRows(db: Db, spaceId: string, limit = 100) {
  return db.discoveryRound.findMany({
    where: { spaceId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

/** A scheduled round that is on runs as soon as it exists; a manual one waits to be asked. */
const firstRun = (enabled: boolean, frequency: RoundFrequency, now: Date) =>
  enabled && frequency !== "manual" ? now : null;

export async function createRound(
  db: Db,
  spaceId: string,
  input: CreateRound,
  creator: { createdByBotId?: string | null; createdByUserId?: string | null },
  now = new Date(),
) {
  return db.discoveryRound.create({
    data: {
      spaceId,
      name: input.name,
      criteria: input.criteria,
      frequency: input.frequency,
      maxResults: input.maxResults,
      enabled: input.enabled,
      ...(input.costCapBrlCents !== undefined ? { costCapBrlCents: input.costCapBrlCents } : {}),
      nextRunAt: firstRun(input.enabled, input.frequency, now),
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
    },
  });
}

/** Changes a round. Turning it on, or changing how often it runs, sets when it runs next. */
export async function updateRound(
  db: Db,
  spaceId: string,
  input: UpdateRoundInput,
  now = new Date(),
): Promise<RoundRow | null> {
  const before = await db.discoveryRound.findFirst({ where: { id: input.id, spaceId } });
  if (!before) return null;
  const enabled = input.enabled ?? before.enabled;
  const frequency = input.frequency ?? frequencyOf(before.frequency);
  const scheduleChanged = input.enabled !== undefined || input.frequency !== undefined;
  const nextRunAt = !scheduleChanged
    ? undefined
    : enabled && frequency !== "manual"
      ? (before.nextRunAt ?? now)
      : null;
  await db.discoveryRound.updateMany({
    where: { id: input.id, spaceId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.criteria !== undefined ? { criteria: input.criteria } : {}),
      ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
      ...(input.maxResults !== undefined ? { maxResults: input.maxResults } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.costCapBrlCents !== undefined ? { costCapBrlCents: input.costCapBrlCents } : {}),
      ...(nextRunAt !== undefined ? { nextRunAt } : {}),
    },
  });
  return db.discoveryRound.findFirst({ where: { id: input.id, spaceId } });
}

export async function deleteRound(db: Db, spaceId: string, id: string): Promise<boolean> {
  const { count } = await db.discoveryRound.deleteMany({ where: { id, spaceId } });
  return count > 0;
}

/** Asks for a run now, whether the round is on or off. The worker takes it on its next pass. */
export async function requestRoundRun(
  db: Db,
  spaceId: string,
  id: string,
  now = new Date(),
): Promise<RoundRow | null> {
  const { count } = await db.discoveryRound.updateMany({
    where: { id, spaceId },
    data: { runRequestedAt: now },
  });
  return count === 0 ? null : db.discoveryRound.findFirst({ where: { id, spaceId } });
}

/**
 * The rounds due to run (scheduled and on, or asked for), each held for a few minutes so another worker leaves it
 * alone. A round whose hold was lost to someone else in between is skipped.
 */
export async function claimDueRounds(db: Db, now: Date, limit = 10): Promise<RoundRow[]> {
  const free = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };
  const due = await db.discoveryRound.findMany({
    where: {
      AND: [free, { runRequestedAt: { not: null } }],
    },
    orderBy: { runRequestedAt: "asc" },
    take: limit,
  });
  const claimed: RoundRow[] = [];
  for (const row of due) {
    const { count } = await db.discoveryRound.updateMany({
      where: { id: row.id, ...free },
      data: { leaseUntil: new Date(now.getTime() + ROUND_LEASE_MS) },
    });
    if (count === 1) claimed.push(row);
  }
  return claimed;
}

/** Records how a run went, lets go of the hold and, for a scheduled round that is on, sets the next run. */
export async function finishRound(
  db: Db,
  row: Pick<RoundRow, "id" | "enabled" | "frequency">,
  result: { status: RoundRunStatus; found: number; stats?: RoundStats },
  now: Date,
): Promise<void> {
  const next = row.enabled ? nextRunAfter(frequencyOf(row.frequency), now) : null;
  await db.discoveryRound.updateMany({
    where: { id: row.id },
    data: {
      lastRunAt: now,
      lastRunStatus: result.status,
      lastRunFound: result.found,
      lastRunStats: result.stats ?? Prisma.DbNull,
      runRequestedAt: null,
      leaseUntil: null,
      nextRunAt: next,
    },
  });
}

/**
 * What a run is doing while it goes (the step, the place, what it has so far), for the screen to say. Written only
 * while the run holds its lease, so a finished run's numbers are never overwritten.
 */
export async function reportRoundProgress(db: Db, id: string, stats: RoundStats): Promise<void> {
  await db.discoveryRound.updateMany({
    where: { id, leaseUntil: { not: null } },
    data: { lastRunStats: stats },
  });
}

export type { DiscoveryCriteria };
