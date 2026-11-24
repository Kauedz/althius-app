import type {
  AccountPendingSuggestion,
  EmitFunnelEventInput,
  FunnelActionKind,
  FunnelEventType,
  FunnelPlaybookId,
  FunnelSpaceConfig,
  FunnelTriggerRun,
  FunnelTriggerRunStatus,
  ListFunnelTriggerRunsInput,
  ProspectReplyMode,
  UpdateFunnelSpaceConfigInput,
} from "@althius/contracts";
import {
  DEFAULT_FUNNEL_SPACE_CONFIG,
  DEFAULT_PROSPECT_REPLY_EVENTS,
  EmitFunnelEventInputSchema,
  FUNNEL_EVENT_TYPES,
  FUNNEL_PLAYBOOK_IDS,
  FUNNEL_TRIGGER_RUN_STATUSES,
  funnelEventIdempotencyKey,
  PROSPECT_REPLY_MODES,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

/** Realtime topic published via Postgres NOTIFY so workers react immediately to funnel events. */
export const FUNNEL_EVENT_REALTIME_TOPIC = "funnel:event";

const DEFAULT_RUN_LIST_LIMIT = 50;
const MAX_RUN_LIST_LIMIT = 100;

type EmitDb = Partial<Pick<PrismaClient, "funnelEvent" | "$queryRawUnsafe">>;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

/**
 * Persists a canonical funnel event at the exact data write site.
 * Deduplicated by `(spaceId, eventType:factId)` so the same fact never fires twice.
 * Safe no-op when called with minimal unit-test Prisma mocks that omit `funnelEvent`.
 */
export async function emitFunnelEvent(
  prisma: EmitDb,
  input: EmitFunnelEventInput,
): Promise<{ emitted: boolean; eventId: string | null }> {
  const parsed = EmitFunnelEventInputSchema.parse(input);
  if (typeof prisma.funnelEvent?.create !== "function") {
    return { emitted: false, eventId: null };
  }
  const idempotencyKey = funnelEventIdempotencyKey(parsed.eventType, parsed.factId);
  try {
    const row = await prisma.funnelEvent.create({
      data: {
        spaceId: parsed.spaceId,
        accountId: parsed.accountId,
        eventType: parsed.eventType,
        idempotencyKey,
        payload: parsed.payload as Prisma.InputJsonValue,
        ...(parsed.occurredAt ? { occurredAt: new Date(parsed.occurredAt) } : {}),
      },
      select: { id: true },
    });
    if (typeof prisma.$queryRawUnsafe === "function") {
      await prisma
        .$queryRawUnsafe(
          "SELECT pg_notify($1, $2)",
          "althius_events",
          JSON.stringify({ topic: FUNNEL_EVENT_REALTIME_TOPIC, payload: parsed.spaceId }),
        )
        .catch(() => undefined);
    }
    return { emitted: true, eventId: row.id };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { emitted: false, eventId: null };
    }
    throw error;
  }
}

function coerceProspectReplyMode(
  value: string | null | undefined,
  legacyAutopilot?: boolean,
): ProspectReplyMode {
  if (value && (PROSPECT_REPLY_MODES as readonly string[]).includes(value)) {
    return value as ProspectReplyMode;
  }
  return legacyAutopilot ? "autopilot" : DEFAULT_FUNNEL_SPACE_CONFIG.prospectReplyMode;
}

function coerceProspectReplyEvents(value: unknown): FunnelEventType[] {
  if (!Array.isArray(value)) return [...DEFAULT_PROSPECT_REPLY_EVENTS];
  const valid = value.filter(
    (item): item is FunnelEventType =>
      typeof item === "string" && (FUNNEL_EVENT_TYPES as readonly string[]).includes(item),
  );
  return [...new Set(valid)];
}

type FunnelSpaceConfigRow = {
  enabled: boolean;
  autopilotSendEnabled: boolean;
  prospectReplyMode?: string | null;
  prospectReplyEvents?: string[] | null;
  autopilotKillSwitch?: boolean | null;
  autopilotKillSwitchAt?: Date | null;
};

function toFunnelSpaceConfigDto(row: FunnelSpaceConfigRow): FunnelSpaceConfig {
  const killSwitch = Boolean(row.autopilotKillSwitch);
  const mode = coerceProspectReplyMode(row.prospectReplyMode, row.autopilotSendEnabled);
  const effectiveAutopilot = mode === "autopilot" && !killSwitch;
  return {
    enabled: row.enabled,
    autopilotSendEnabled: effectiveAutopilot,
    prospectReplyMode: mode,
    prospectReplyEvents: coerceProspectReplyEvents(row.prospectReplyEvents),
    autopilotKillSwitch: killSwitch,
    autopilotKillSwitchAt: row.autopilotKillSwitchAt
      ? row.autopilotKillSwitchAt.toISOString()
      : null,
  };
}

export async function getFunnelSpaceConfig(
  prisma: Partial<Pick<PrismaClient, "funnelSpaceConfig">>,
  spaceId: string,
): Promise<FunnelSpaceConfig> {
  if (typeof prisma.funnelSpaceConfig?.findUnique !== "function") {
    return {
      ...DEFAULT_FUNNEL_SPACE_CONFIG,
      prospectReplyEvents: [...DEFAULT_PROSPECT_REPLY_EVENTS],
    };
  }
  const row = await prisma.funnelSpaceConfig.findUnique({
    where: { spaceId },
    select: {
      enabled: true,
      autopilotSendEnabled: true,
      prospectReplyMode: true,
      prospectReplyEvents: true,
      autopilotKillSwitch: true,
      autopilotKillSwitchAt: true,
    },
  });
  return row
    ? toFunnelSpaceConfigDto(row)
    : {
        ...DEFAULT_FUNNEL_SPACE_CONFIG,
        prospectReplyEvents: [...DEFAULT_PROSPECT_REPLY_EVENTS],
      };
}

export async function upsertFunnelSpaceConfig(
  prisma: Pick<PrismaClient, "funnelSpaceConfig">,
  spaceId: string,
  patch: UpdateFunnelSpaceConfigInput,
  options: { userId?: string | null; now?: Date } = {},
): Promise<FunnelSpaceConfig> {
  const now = options.now ?? new Date();
  const current = await getFunnelSpaceConfig(prisma, spaceId);

  let nextMode: ProspectReplyMode = current.prospectReplyMode;
  if (patch.prospectReplyMode !== undefined) {
    nextMode = patch.prospectReplyMode;
  } else if (patch.autopilotSendEnabled !== undefined) {
    nextMode = patch.autopilotSendEnabled
      ? "autopilot"
      : current.prospectReplyMode === "autopilot"
        ? "suggest"
        : current.prospectReplyMode;
  }

  let nextKillSwitch = current.autopilotKillSwitch;
  let nextKillSwitchAt: Date | null | undefined;
  let nextKillSwitchByUserId: string | null | undefined;

  if (patch.autopilotKillSwitch === true) {
    nextKillSwitch = true;
    nextKillSwitchAt = now;
    nextKillSwitchByUserId = options.userId ?? null;
  } else if (patch.autopilotKillSwitch === false) {
    nextKillSwitch = false;
    nextKillSwitchAt = null;
    nextKillSwitchByUserId = null;
  } else if (
    patch.prospectReplyMode === "autopilot" ||
    (patch.prospectReplyMode === undefined && patch.autopilotSendEnabled === true)
  ) {
    // Explicit re-opt-in to autopilot clears a previous kill switch.
    nextKillSwitch = false;
    nextKillSwitchAt = null;
    nextKillSwitchByUserId = null;
  } else if (patch.prospectReplyMode === "off" || patch.prospectReplyMode === "suggest") {
    nextKillSwitch = false;
    nextKillSwitchAt = null;
    nextKillSwitchByUserId = null;
  }

  const nextAutopilotSendEnabled = nextMode === "autopilot" && !nextKillSwitch;
  const nextEnabled = patch.enabled ?? current.enabled;
  const nextEvents =
    patch.prospectReplyEvents !== undefined
      ? [...new Set(patch.prospectReplyEvents)]
      : current.prospectReplyEvents;

  const row = await prisma.funnelSpaceConfig.upsert({
    where: { spaceId },
    create: {
      spaceId,
      enabled: nextEnabled,
      autopilotSendEnabled: nextAutopilotSendEnabled,
      prospectReplyMode: nextMode,
      prospectReplyEvents: nextEvents,
      autopilotKillSwitch: nextKillSwitch,
      ...(nextKillSwitchAt !== undefined ? { autopilotKillSwitchAt: nextKillSwitchAt } : {}),
      ...(nextKillSwitchByUserId !== undefined
        ? { autopilotKillSwitchByUserId: nextKillSwitchByUserId }
        : {}),
    },
    update: {
      enabled: nextEnabled,
      autopilotSendEnabled: nextAutopilotSendEnabled,
      prospectReplyMode: nextMode,
      prospectReplyEvents: nextEvents,
      autopilotKillSwitch: nextKillSwitch,
      ...(nextKillSwitchAt !== undefined ? { autopilotKillSwitchAt: nextKillSwitchAt } : {}),
      ...(nextKillSwitchByUserId !== undefined
        ? { autopilotKillSwitchByUserId: nextKillSwitchByUserId }
        : {}),
    },
    select: {
      enabled: true,
      autopilotSendEnabled: true,
      prospectReplyMode: true,
      prospectReplyEvents: true,
      autopilotKillSwitch: true,
      autopilotKillSwitchAt: true,
    },
  });
  return toFunnelSpaceConfigDto(row);
}

/** Emergency stop: immediately halts automatic prospect sends for the space. */
export async function activateAutopilotKillSwitch(
  prisma: Pick<PrismaClient, "funnelSpaceConfig">,
  spaceId: string,
  userId?: string | null,
  now: Date = new Date(),
): Promise<FunnelSpaceConfig> {
  return upsertFunnelSpaceConfig(prisma, spaceId, { autopilotKillSwitch: true }, { userId, now });
}

/**
 * Enforces the repeat cutoff: at most one open draft/approval of the same playbook for the same account.
 */
export async function hasOpenFunnelDraft(
  prisma: Pick<PrismaClient, "funnelTriggerRun" | "targetSequence" | "run"> &
    Partial<Pick<PrismaClient, "prospectReplyDraft">>,
  input: {
    spaceId: string;
    accountId: string;
    playbookId: FunnelPlaybookId;
    action: FunnelActionKind;
  },
): Promise<boolean> {
  if (input.action === "propose_sequence") {
    const openSequence = await prisma.targetSequence.findFirst({
      where: {
        spaceId: input.spaceId,
        accountId: input.accountId,
        status: "proposed",
      },
      select: { id: true },
    });
    if (openSequence) return true;
  }

  const openTriggerRuns = await prisma.funnelTriggerRun.findMany({
    where: {
      spaceId: input.spaceId,
      accountId: input.accountId,
      playbookId: input.playbookId,
      status: "awaiting_approval",
    },
    select: { sequenceId: true, runId: true, prospectDraftId: true },
    take: 10,
  });
  if (openTriggerRuns.length === 0) return false;

  const sequenceIds = openTriggerRuns.flatMap((row) => (row.sequenceId ? [row.sequenceId] : []));
  if (sequenceIds.length > 0) {
    const stillProposed = await prisma.targetSequence.findFirst({
      where: { id: { in: sequenceIds }, spaceId: input.spaceId, status: "proposed" },
      select: { id: true },
    });
    if (stillProposed) return true;
  }

  const runIds = openTriggerRuns.flatMap((row) => (row.runId ? [row.runId] : []));
  if (runIds.length > 0) {
    const stillWaiting = await prisma.run.findFirst({
      where: {
        id: { in: runIds },
        spaceId: input.spaceId,
        status: { in: ["queued", "leased", "running", "waiting_input"] },
      },
      select: { id: true },
    });
    if (stillWaiting) return true;
  }

  const draftIds = openTriggerRuns.flatMap((row) =>
    row.prospectDraftId ? [row.prospectDraftId] : [],
  );
  if (draftIds.length > 0 && typeof prisma.prospectReplyDraft?.findFirst === "function") {
    const stillPending = await prisma.prospectReplyDraft.findFirst({
      where: {
        id: { in: draftIds },
        spaceId: input.spaceId,
        status: { in: ["pending", "sending"] },
      },
      select: { id: true },
    });
    if (stillPending) return true;
  }

  return false;
}

function coerceEventType(value: string): FunnelEventType {
  return (FUNNEL_EVENT_TYPES as readonly string[]).includes(value)
    ? (value as FunnelEventType)
    : "account_stage_changed";
}

function coercePlaybookId(value: string): FunnelPlaybookId {
  return (FUNNEL_PLAYBOOK_IDS as readonly string[]).includes(value)
    ? (value as FunnelPlaybookId)
    : "custom";
}

function coerceRunStatus(value: string): FunnelTriggerRunStatus {
  return (FUNNEL_TRIGGER_RUN_STATUSES as readonly string[]).includes(value)
    ? (value as FunnelTriggerRunStatus)
    : "failed";
}

/** Recent funnel trigger executions for the space, with live approval status resolution. */
export async function listFunnelTriggerRuns(
  prisma: Pick<PrismaClient, "funnelTriggerRun" | "targetSequence" | "run"> &
    Partial<Pick<PrismaClient, "prospectReplyDraft">>,
  spaceId: string,
  filter: ListFunnelTriggerRunsInput = {},
): Promise<FunnelTriggerRun[]> {
  const take = Math.min(filter.limit ?? DEFAULT_RUN_LIST_LIMIT, MAX_RUN_LIST_LIMIT);
  const rows = await prisma.funnelTriggerRun.findMany({
    where: {
      spaceId,
      ...(filter.routineId ? { routineId: filter.routineId } : {}),
      ...(filter.accountId ? { accountId: filter.accountId } : {}),
    },
    include: {
      routine: { select: { name: true, botId: true, bot: { select: { name: true } } } },
      account: { select: { name: true, domain: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });

  const pendingSeqIds = rows.flatMap((row) =>
    row.status === "awaiting_approval" && row.sequenceId ? [row.sequenceId] : [],
  );
  const pendingRunIds = rows.flatMap((row) =>
    row.status === "awaiting_approval" && row.runId ? [row.runId] : [],
  );
  const pendingDraftIds = rows.flatMap((row) =>
    row.status === "awaiting_approval" && row.prospectDraftId ? [row.prospectDraftId] : [],
  );

  const [seqRows, runRows, draftRows] = await Promise.all([
    pendingSeqIds.length > 0
      ? prisma.targetSequence.findMany({
          where: { spaceId, id: { in: pendingSeqIds } },
          select: { id: true, status: true },
        })
      : Promise.resolve([]),
    pendingRunIds.length > 0
      ? prisma.run.findMany({
          where: { spaceId, id: { in: pendingRunIds } },
          select: { id: true, status: true },
        })
      : Promise.resolve([]),
    pendingDraftIds.length > 0 && typeof prisma.prospectReplyDraft?.findMany === "function"
      ? prisma.prospectReplyDraft.findMany({
          where: { spaceId, id: { in: pendingDraftIds } },
          select: { id: true, status: true },
        })
      : Promise.resolve([]),
  ]);

  const seqStatusById = new Map(seqRows.map((s) => [s.id, s.status]));
  const runStatusById = new Map(runRows.map((r) => [r.id, r.status]));
  const draftStatusById = new Map(draftRows.map((d) => [d.id, d.status]));

  return rows.map((row) => {
    let status = coerceRunStatus(row.status);
    let reason = row.reason;
    if (status === "awaiting_approval") {
      if (row.sequenceId) {
        const seqStatus = seqStatusById.get(row.sequenceId);
        if (seqStatus && seqStatus !== "proposed") {
          status = "succeeded";
        }
      } else if (row.prospectDraftId) {
        const draftStatus = draftStatusById.get(row.prospectDraftId);
        if (draftStatus === "sent") status = "succeeded";
        else if (draftStatus === "rejected") {
          status = "ignored_filter";
          reason = reason ?? "draft_rejected";
        } else if (draftStatus === "failed") {
          status = "failed";
        }
      } else if (row.runId) {
        const runStatus = runStatusById.get(row.runId);
        if (runStatus === "completed") status = "succeeded";
        else if (runStatus === "failed" || runStatus === "cancelled") status = "failed";
      }
    }
    return {
      id: row.id,
      routineId: row.routineId,
      routineName: row.routine.name,
      botId: row.routine.botId,
      botName: row.routine.bot.name,
      eventId: row.eventId,
      eventType: coerceEventType(row.eventType),
      accountId: row.accountId,
      accountName: row.account.name,
      accountDomain: row.account.domain,
      playbookId: coercePlaybookId(row.playbookId),
      status,
      generatedApproval: row.generatedApproval,
      usedModel: row.usedModel,
      approvalKind:
        row.approvalKind === "sequence" ||
        row.approvalKind === "chat" ||
        row.approvalKind === "prospect_draft"
          ? row.approvalKind
          : null,
      sequenceId: row.sequenceId,
      runId: row.runId,
      messageId: row.messageId,
      prospectDraftId: row.prospectDraftId ?? null,
      summary: row.summary,
      reason,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/** Pending approval suggestions for one account, displayed concisely on its page. */
export async function listAccountPendingSuggestions(
  prisma: Pick<PrismaClient, "targetSequence" | "funnelTriggerRun" | "run"> &
    Partial<Pick<PrismaClient, "prospectReplyDraft">>,
  spaceId: string,
  accountId: string,
  userId: string,
): Promise<AccountPendingSuggestion[]> {
  const [proposedSequences, pendingTriggerRuns, pendingDrafts] = await Promise.all([
    prisma.targetSequence.findMany({
      where: { spaceId, accountId, status: "proposed" },
      select: { id: true, name: true, createdByBotId: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }],
      take: 5,
    }),
    prisma.funnelTriggerRun.findMany({
      where: { spaceId, accountId, status: "awaiting_approval" },
      include: { routine: { select: { name: true, botId: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 10,
    }),
    typeof prisma.prospectReplyDraft?.findMany === "function"
      ? prisma.prospectReplyDraft.findMany({
          where: { spaceId, accountId, status: "pending" },
          select: {
            id: true,
            botId: true,
            channel: true,
            recipientName: true,
            contextSummary: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "desc" }],
          take: 5,
        })
      : Promise.resolve([]),
  ]);

  const chatRunIds = pendingTriggerRuns.flatMap((row) =>
    row.approvalKind === "chat" && row.runId ? [row.runId] : [],
  );
  const waitingRuns =
    chatRunIds.length > 0
      ? await prisma.run.findMany({
          where: {
            id: { in: chatRunIds },
            spaceId,
            userId,
            status: "waiting_input",
            bot: { archivedAt: null },
          },
          select: { id: true },
        })
      : [];
  const waitingRunIds = new Set(waitingRuns.map((r) => r.id));

  const triggerBySequenceId = new Map(
    pendingTriggerRuns
      .filter((row) => Boolean(row.sequenceId))
      .map((row) => [row.sequenceId!, row]),
  );
  const triggerByDraftId = new Map(
    pendingTriggerRuns
      .filter((row) => Boolean(row.prospectDraftId))
      .map((row) => [row.prospectDraftId!, row]),
  );

  const suggestions: AccountPendingSuggestion[] = [];

  for (const seq of proposedSequences) {
    const linked = triggerBySequenceId.get(seq.id);
    suggestions.push({
      id: linked?.id ?? seq.id,
      kind: "sequence",
      title: seq.name,
      summary: linked?.summary ?? null,
      sequenceId: seq.id,
      botId: linked?.routine.botId ?? seq.createdByBotId ?? null,
      runId: null,
      draftId: null,
      playbookId: linked ? coercePlaybookId(linked.playbookId) : null,
      createdAt: seq.createdAt.toISOString(),
    });
  }

  for (const draft of pendingDrafts) {
    const linked = triggerByDraftId.get(draft.id);
    suggestions.push({
      id: linked?.id ?? draft.id,
      kind: "prospect_draft",
      title:
        linked?.routine.name ??
        (draft.recipientName ? `Rascunho para ${draft.recipientName}` : "Rascunho de mensagem"),
      summary: linked?.summary ?? draft.contextSummary ?? null,
      sequenceId: null,
      botId: draft.botId,
      runId: null,
      draftId: draft.id,
      playbookId: linked ? coercePlaybookId(linked.playbookId) : null,
      createdAt: draft.createdAt.toISOString(),
    });
  }

  for (const triggerRun of pendingTriggerRuns) {
    if (triggerRun.approvalKind !== "chat" || !triggerRun.runId) continue;
    if (!waitingRunIds.has(triggerRun.runId)) continue;
    suggestions.push({
      id: triggerRun.id,
      kind: "chat",
      title: triggerRun.routine.name,
      summary: triggerRun.summary,
      sequenceId: null,
      botId: triggerRun.routine.botId,
      runId: triggerRun.runId,
      draftId: null,
      playbookId: coercePlaybookId(triggerRun.playbookId),
      createdAt: triggerRun.createdAt.toISOString(),
    });
  }

  return suggestions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
