import type { PrismaClient } from "@althius/db";
import { saveAgentMemoryFact, searchAgentMemoryFacts } from "@althius/db";

export type InterruptionTier = "interrupt_now" | "digest" | "silent";

export type AlwaysOnEventKind =
  | "inbound_reply"
  | "meeting_booked"
  | "approval_needed"
  | "hot_signal_high_priority"
  | "next_step_overdue_critical"
  | "account_hot_unworked"
  | "account_stale_in_stage"
  | "next_step_overdue"
  | "routine_signal"
  | "low_confidence_noise";

export interface StandingBriefConfig {
  enabled: boolean;
  /** Local hour (0-23) for the Morning Revenue Digest (silent when nothing changed). */
  digestHourLocal: number;
  timezone: string;
  /** Quiet hours start (0-23, local time). Non-inbound alerts wait for digest during quiet hours. */
  quietHoursStart: number;
  /** Quiet hours end (0-23, local time). */
  quietHoursEnd: number;
  /** Maximum immediate interruptions per day outside direct inbound replies/bookings/approvals. */
  maxImmediateInterruptionsPerDay: number;
  /** Minimum hours before re-alerting the same account + reason. */
  accountCooldownHours: number;
  /** Autonomous paid credit ceiling per day (default 0: free sources only unless explicitly raised). */
  autonomousPaidCreditsLimit: number;
  /** Free/catalog signals checked automatically by the background monitor. */
  monitorSignals: string[];
}

export const DEFAULT_STANDING_BRIEF: StandingBriefConfig = {
  enabled: true,
  digestHourLocal: 8,
  timezone: "America/Sao_Paulo",
  quietHoursStart: 21,
  quietHoursEnd: 8,
  maxImmediateInterruptionsPerDay: 3,
  accountCooldownHours: 48,
  autonomousPaidCreditsLimit: 0,
  monitorSignals: [
    "noticias",
    "licitacoes",
    "financiamento-bndes-finep",
    "registro",
    "reengajamento",
  ],
};

export const STANDING_BRIEF_MEMORY_KEY = "standing_brief_config";

export interface InterruptionEvent {
  kind: AlwaysOnEventKind;
  accountId?: string;
  accountName?: string;
  reasonKey: string;
  title: string;
  summary: string;
  occurredAt: Date;
}

export interface InterruptionBudgetState {
  /** Number of non-inbound immediate interruptions already sent today in workspace local time. */
  immediateInterruptionsToday: number;
  /** Map of `${accountId}:${reasonKey}` -> ISO timestamp of last alert sent. */
  recentAccountAlerts: ReadonlyMap<string, Date>;
  now?: Date;
}

export interface InterruptionDecision {
  tier: InterruptionTier;
  reason: string;
}

const ALWAYS_INTERRUPT_KINDS: ReadonlySet<AlwaysOnEventKind> = new Set([
  "inbound_reply",
  "meeting_booked",
  "approval_needed",
]);

const HIGH_URGENCY_KINDS: ReadonlySet<AlwaysOnEventKind> = new Set([
  "hot_signal_high_priority",
  "next_step_overdue_critical",
  "account_hot_unworked",
]);

const DIGEST_KINDS: ReadonlySet<AlwaysOnEventKind> = new Set([
  "account_stale_in_stage",
  "next_step_overdue",
  "routine_signal",
]);

/** Returns the local hour (0-23) for a Date in an IANA timezone, falling back to UTC on invalid TZ. */
export function localHourInTimezone(date: Date, timezone: string): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      hour12: false,
      timeZone: timezone,
    }).format(date);
    const parsed = Number.parseInt(formatted, 10);
    return Number.isFinite(parsed) ? parsed % 24 : date.getUTCHours();
  } catch {
    return date.getUTCHours();
  }
}

export function isWithinQuietHours(
  date: Date,
  config: Pick<StandingBriefConfig, "quietHoursStart" | "quietHoursEnd" | "timezone">,
): boolean {
  const hour = localHourInTimezone(date, config.timezone);
  const start = config.quietHoursStart;
  const end = config.quietHoursEnd;
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  // Wraps past midnight (e.g. 21:00 .. 08:00)
  return hour >= start || hour < end;
}

/**
 * Deterministic 3-tier Cost-of-Waiting Interruption Policy:
 * - `interrupt_now`: only when waiting actually costs the customer something (direct reply,
 *   meeting booked, approval needed, or high-urgency hot unworked account within daily budget).
 * - `digest`: worth knowing, bundled into the Morning Revenue Digest (never interrupts).
 * - `silent`: noise, disabled policy, or same account/reason inside cooldown window (`NO_RESPONSE`).
 */
export function decideInterruption(
  event: InterruptionEvent,
  config: StandingBriefConfig,
  state: InterruptionBudgetState,
): InterruptionDecision {
  if (!config.enabled) {
    return { tier: "silent", reason: "standing_brief_disabled" };
  }
  if (event.kind === "low_confidence_noise") {
    return { tier: "silent", reason: "low_confidence_noise" };
  }

  // Direct customer replies, booked meetings, and explicit approval blocks ALWAYS interrupt:
  // waiting directly costs revenue or blocks requested work.
  if (ALWAYS_INTERRUPT_KINDS.has(event.kind)) {
    return { tier: "interrupt_now", reason: `always_interrupt:${event.kind}` };
  }

  const now = state.now ?? new Date();
  const alertKey = event.accountId ? `${event.accountId}:${event.reasonKey}` : event.reasonKey;
  const lastAlert = state.recentAccountAlerts.get(alertKey);
  if (lastAlert) {
    const elapsedHours = (now.getTime() - lastAlert.getTime()) / 3_600_000;
    if (elapsedHours < config.accountCooldownHours) {
      return {
        tier: "silent",
        reason: `cooldown_active:${Math.ceil(config.accountCooldownHours - elapsedHours)}h_remaining`,
      };
    }
  }

  if (HIGH_URGENCY_KINDS.has(event.kind)) {
    if (isWithinQuietHours(now, config)) {
      return { tier: "digest", reason: "deferred_quiet_hours" };
    }
    if (state.immediateInterruptionsToday >= config.maxImmediateInterruptionsPerDay) {
      return { tier: "digest", reason: "daily_interruption_budget_reached" };
    }
    return { tier: "interrupt_now", reason: `cost_of_waiting:${event.kind}` };
  }

  if (DIGEST_KINDS.has(event.kind)) {
    return { tier: "digest", reason: `bundled_for_digest:${event.kind}` };
  }

  return { tier: "silent", reason: "unclassified_event" };
}

/**
 * Formats the Morning Revenue Digest. Returns `null` when there are zero actionable items so the
 * always-on routine emits `NO_RESPONSE` and never spams an empty "tudo tranquilo" ping.
 */
export function buildMorningRevenueDigest(
  items: ReadonlyArray<{
    kind: AlwaysOnEventKind;
    accountName: string;
    title: string;
    summary: string;
  }>,
): string | null {
  if (items.length === 0) return null;
  const urgent = items.filter(
    (i) => ALWAYS_INTERRUPT_KINDS.has(i.kind) || HIGH_URGENCY_KINDS.has(i.kind),
  );
  const pipeline = items.filter((i) => !urgent.includes(i));

  const lines: string[] = [`**Resumo Matinal de Receita (${items.length} pendência(s))**`];
  if (urgent.length > 0) {
    lines.push("\n**Ação prioritária hoje:**");
    for (const item of urgent.slice(0, 8)) {
      lines.push(`- **${item.accountName}** — ${item.title}: ${item.summary}`);
    }
  }
  if (pipeline.length > 0) {
    lines.push("\n**Radar do pipeline:**");
    for (const item of pipeline.slice(0, 10)) {
      lines.push(`- **${item.accountName}** — ${item.title}: ${item.summary}`);
    }
  }
  return lines.join("\n");
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function normalizeStandingBriefConfig(
  raw: Partial<StandingBriefConfig> | null | undefined,
): StandingBriefConfig {
  const input = raw ?? {};
  const monitorSignals = Array.isArray(input.monitorSignals)
    ? input.monitorSignals
        .map((s) => String(s ?? "").trim())
        .filter(Boolean)
        .slice(0, 15)
    : DEFAULT_STANDING_BRIEF.monitorSignals;
  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : DEFAULT_STANDING_BRIEF.enabled,
    digestHourLocal: clampInt(input.digestHourLocal, 0, 23, DEFAULT_STANDING_BRIEF.digestHourLocal),
    timezone:
      typeof input.timezone === "string" && input.timezone.trim()
        ? input.timezone.trim().slice(0, 64)
        : DEFAULT_STANDING_BRIEF.timezone,
    quietHoursStart: clampInt(input.quietHoursStart, 0, 23, DEFAULT_STANDING_BRIEF.quietHoursStart),
    quietHoursEnd: clampInt(input.quietHoursEnd, 0, 23, DEFAULT_STANDING_BRIEF.quietHoursEnd),
    maxImmediateInterruptionsPerDay: clampInt(
      input.maxImmediateInterruptionsPerDay,
      0,
      10,
      DEFAULT_STANDING_BRIEF.maxImmediateInterruptionsPerDay,
    ),
    accountCooldownHours: clampInt(
      input.accountCooldownHours,
      1,
      168,
      DEFAULT_STANDING_BRIEF.accountCooldownHours,
    ),
    autonomousPaidCreditsLimit: clampInt(
      input.autonomousPaidCreditsLimit,
      0,
      500,
      DEFAULT_STANDING_BRIEF.autonomousPaidCreditsLimit,
    ),
    monitorSignals:
      monitorSignals.length > 0 ? monitorSignals : DEFAULT_STANDING_BRIEF.monitorSignals,
  };
}

/** Loads workspace Standing Brief configuration from `agent_memory_facts` (strictly scoped by `spaceId`). */
export async function loadStandingBriefConfig(
  prisma: Partial<Pick<PrismaClient, "agentMemoryFact">>,
  spaceId: string,
): Promise<StandingBriefConfig> {
  if (typeof prisma.agentMemoryFact?.findMany !== "function") {
    return { ...DEFAULT_STANDING_BRIEF };
  }
  const rows = await searchAgentMemoryFacts(prisma as Pick<PrismaClient, "agentMemoryFact">, {
    spaceId,
    scope: "workspace",
    scopeId: spaceId,
    query: STANDING_BRIEF_MEMORY_KEY,
    limit: 5,
  });
  const exact = rows.find((r) => r.key === STANDING_BRIEF_MEMORY_KEY);
  if (!exact) return { ...DEFAULT_STANDING_BRIEF };
  try {
    return normalizeStandingBriefConfig(JSON.parse(exact.content) as Partial<StandingBriefConfig>);
  } catch {
    return { ...DEFAULT_STANDING_BRIEF };
  }
}

/** Persists workspace Standing Brief configuration strictly scoped by `spaceId`. */
export async function saveStandingBriefConfig(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  input: {
    spaceId: string;
    patch: Partial<StandingBriefConfig>;
    botId?: string | null;
    userId?: string | null;
  },
): Promise<StandingBriefConfig> {
  const current = await loadStandingBriefConfig(prisma, input.spaceId);
  const next = normalizeStandingBriefConfig({ ...current, ...input.patch });
  await saveAgentMemoryFact(prisma, {
    spaceId: input.spaceId,
    scope: "workspace",
    scopeId: input.spaceId,
    category: "rule",
    key: STANDING_BRIEF_MEMORY_KEY,
    content: JSON.stringify(next),
    source: "standing_brief",
    createdByBotId: input.botId ?? null,
    createdByUserId: input.userId ?? null,
  });
  return next;
}
