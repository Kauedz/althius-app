import type {
  AdapterContext,
  AgentHomeStore,
  ComputerRef,
  JobPublisher,
  SandboxProvider,
} from "@althius/adapter-kit";
import type { PrismaClient, ThreadEvents } from "@althius/db";
import { getLogger } from "@althius/logging";
import { provisionComputer } from "./computer-lifecycle.js";

export const PREWARM_COOLDOWN_MS = 2 * 60_000;
export const ROUTINE_PREWARM_WINDOW_MS = 2 * 60_000;
export const DEFAULT_PREWARM_MAX_CONCURRENT = 2;

export const GRAPHICAL_TOOL_NAMES = new Set([
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
]);

const lastPrewarmByBot = new Map<string, number>();
const lastGraphicalUseByBot = new Map<string, boolean>();
let activePrewarms = 0;

const PREWARM_PROMPT_PATTERN =
  /\b(?:planilha|excel|xlsx|csv|json|cnpj|importar|importa[çc][ãa]o|arquivo|anexo|script|python|navegador|browser|chrome|chromium|aba|sess[ãa]o|tab|site|p[áa]gina|web|url|tela|computador|slide|pdf|relat[oó]rio|baixe|download|extraia|scrape)\b|https?:\/\//i;

const INTERACTIVE_PREWARM_TRIGGERS = new Set(["user", "messaging", "follow_up", "resume"]);

export function resetPrewarmCooldownForTests(): void {
  lastPrewarmByBot.clear();
  lastGraphicalUseByBot.clear();
  activePrewarms = 0;
}

export function isGraphicalToolName(toolName: string | null | undefined): boolean {
  return Boolean(toolName && GRAPHICAL_TOOL_NAMES.has(toolName));
}

export function recordBotGraphicalToolUsage(
  botId: string,
  toolName: string | null | undefined,
): void {
  lastGraphicalUseByBot.set(botId, isGraphicalToolName(toolName));
}

export function readMaxConcurrentPrewarms(
  raw = process.env.COMPUTER_PREWARM_MAX_CONCURRENT,
): number {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return DEFAULT_PREWARM_MAX_CONCURRENT;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_PREWARM_MAX_CONCURRENT;
}

/** Heuristic from recorded tool usage / recent run events to avoid warming headless-only runs' browsers. */
export async function lastRunUsedGraphicalTools(
  prisma: PrismaClient,
  botId: string,
): Promise<boolean> {
  if (lastGraphicalUseByBot.has(botId)) {
    return lastGraphicalUseByBot.get(botId) === true;
  }
  const threadEventRepo = (
    prisma as unknown as {
      threadEvent?: {
        findFirst?: (args: unknown) => Promise<{ payload?: Record<string, unknown> | null } | null>;
      };
    }
  ).threadEvent;
  if (!threadEventRepo?.findFirst) return false;
  try {
    const latest = await threadEventRepo.findFirst({
      where: {
        botId,
        type: { in: ["agent.tool.completed", "agent.tool.called", "computer.command"] },
      },
      orderBy: { createdAt: "desc" },
      select: { payload: true },
    });
    const payload = latest?.payload;
    if (!payload) return false;
    const toolName =
      typeof payload.toolName === "string"
        ? payload.toolName
        : typeof payload.tool === "string"
          ? payload.tool
          : typeof payload.name === "string"
            ? payload.name
            : null;
    return isGraphicalToolName(toolName);
  } catch {
    return false;
  }
}

export type PrewarmReason = "panel" | "composer" | "routine" | "message";

export interface PrewarmCoordinator {
  reserve: (botId: string, options?: { maxConcurrent?: number; now?: number }) => boolean;
  release: () => void;
  activeCount: () => number;
}

/** Injectable coordinator enforcing per-bot 2-min throttling and global max-concurrency cap. */
export function createPrewarmCoordinator(options?: {
  maxConcurrent?: number;
  cooldownMs?: number;
  now?: () => number;
}): PrewarmCoordinator {
  const defaultMax = options?.maxConcurrent ?? DEFAULT_PREWARM_MAX_CONCURRENT;
  const cooldownMs = options?.cooldownMs ?? PREWARM_COOLDOWN_MS;
  const getNow = options?.now ?? (() => Date.now());
  const perBot = new Map<string, number>();
  let active = 0;

  return {
    reserve(botId, callOpts) {
      const cap = Math.max(1, callOpts?.maxConcurrent ?? defaultMax);
      if (active >= cap) return false;
      const now = callOpts?.now ?? getNow();
      const last = perBot.get(botId);
      if (last !== undefined && now - last < cooldownMs) return false;
      perBot.set(botId, now);
      active += 1;
      return true;
    },
    release() {
      active = Math.max(0, active - 1);
    },
    activeCount() {
      return active;
    },
  };
}

export function tryReserveGlobalPrewarmSlot(
  botId: string,
  options?: { maxConcurrent?: number; now?: number },
): boolean {
  const cap = options?.maxConcurrent ?? readMaxConcurrentPrewarms();
  if (activePrewarms >= cap) return false;
  const now = options?.now ?? Date.now();
  const last = lastPrewarmByBot.get(botId);
  if (last !== undefined && now - last < PREWARM_COOLDOWN_MS) return false;
  lastPrewarmByBot.set(botId, now);
  activePrewarms += 1;
  return true;
}

export function releaseGlobalPrewarmSlot(): void {
  activePrewarms = Math.max(0, activePrewarms - 1);
}

/**
 * Warms a bot's computer in the background without ever throwing or blocking callers.
 * Enforces both per-bot cooldown (2m) and COMPUTER_PREWARM_MAX_CONCURRENT.
 */
export function triggerBackgroundComputerPrewarm(input: {
  deps: {
    prisma: PrismaClient;
    sandbox: SandboxProvider;
    home: AgentHomeStore;
    jobs: JobPublisher;
    events: ThreadEvents;
    dataDir?: string;
  };
  botId: string;
  computerId: string;
  context: AdapterContext;
  reason: PrewarmReason;
  graphical: boolean;
  maxConcurrent?: number;
  now?: number;
  onSettled?: () => void;
}): boolean {
  if (
    !tryReserveGlobalPrewarmSlot(input.botId, {
      maxConcurrent: input.maxConcurrent,
      now: input.now,
    })
  ) {
    return false;
  }
  getLogger().info("computer.warmed", {
    reason: input.reason,
    botId: input.botId,
    computerId: input.computerId,
    graphical: input.graphical,
  });
  void provisionComputer(input.deps, input.computerId, input.context)
    .then(async (ref) => {
      if (input.graphical && input.deps.sandbox.connectScreen) {
        await input.deps.sandbox
          .connectScreen(ref, { view: "stream", interactive: false }, input.context)
          .catch(() => undefined);
      }
    })
    .catch((error: unknown) => {
      getLogger().warn("computer.warm_failed", {
        reason: input.reason,
        botId: input.botId,
        computerId: input.computerId,
        error,
      });
    })
    .finally(() => {
      releaseGlobalPrewarmSlot();
      input.onSettled?.();
    });
  return true;
}

/**
 * Decide whether a run should warm up the bot's computer in the background, rate-limited per bot
 * and disabled unless ASSISTANT_PREWARM_COMPUTER=true.
 */
export function shouldPrewarmBotComputer(input: {
  botId: string;
  trigger: string;
  prompt: string;
  hasAttachments?: boolean;
  enabled?: boolean;
  now?: number;
}): boolean {
  const enabled = input.enabled ?? process.env.ASSISTANT_PREWARM_COMPUTER === "true";
  if (!enabled) return false;
  if (!INTERACTIVE_PREWARM_TRIGGERS.has(input.trigger)) return false;
  const matches = Boolean(input.hasAttachments) || PREWARM_PROMPT_PATTERN.test(input.prompt);
  if (!matches) return false;
  const now = input.now ?? Date.now();
  const last = lastPrewarmByBot.get(input.botId);
  if (last !== undefined && now - last < PREWARM_COOLDOWN_MS) return false;
  lastPrewarmByBot.set(input.botId, now);
  return true;
}

/**
 * Reserves a global prewarm slot for an interactive run while honoring ASSISTANT_PREWARM_COMPUTER,
 * the per-bot cooldown, and COMPUTER_PREWARM_MAX_CONCURRENT. Returns a release callback when
 * prewarm should proceed, or null otherwise.
 */
export function reserveRunComputerPrewarm(input: {
  botId: string;
  trigger: string;
  prompt: string;
  hasAttachments?: boolean;
  computerState?: string | null;
  enabled?: boolean;
  maxConcurrent?: number;
  now?: number;
}): (() => void) | null {
  const enabled = input.enabled ?? process.env.ASSISTANT_PREWARM_COMPUTER === "true";
  if (!enabled) return null;
  if (!INTERACTIVE_PREWARM_TRIGGERS.has(input.trigger)) return null;
  if (input.computerState === "running" || input.computerState === "booting") return null;
  const matches = Boolean(input.hasAttachments) || PREWARM_PROMPT_PATTERN.test(input.prompt);
  if (!matches) return null;
  if (
    !tryReserveGlobalPrewarmSlot(input.botId, {
      maxConcurrent: input.maxConcurrent,
      now: input.now,
    })
  ) {
    return null;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseGlobalPrewarmSlot();
  };
}

/**
 * Decide whether an upcoming routine within the 2-minute window should warm up the bot's computer,
 * reusing the same per-bot cooldown and ASSISTANT_PREWARM_COMPUTER flag.
 */
export function shouldPrewarmRoutineComputer(input: {
  botId: string;
  prompt: string;
  nextRunAt: Date | null | undefined;
  enabled?: boolean;
  now?: number;
}): boolean {
  const enabled = input.enabled ?? process.env.ASSISTANT_PREWARM_COMPUTER === "true";
  if (!enabled || !input.nextRunAt) return false;
  const now = input.now ?? Date.now();
  const deltaMs = input.nextRunAt.getTime() - now;
  if (deltaMs <= 0 || deltaMs > ROUTINE_PREWARM_WINDOW_MS) return false;
  if (!PREWARM_PROMPT_PATTERN.test(input.prompt)) return false;
  const last = lastPrewarmByBot.get(input.botId);
  if (last !== undefined && now - last < PREWARM_COOLDOWN_MS) return false;
  lastPrewarmByBot.set(input.botId, now);
  return true;
}

/**
 * A run's computer, started the first time a tool needs it.
 *
 * Remote computers bill while they run, so a run that never touches its computer must not
 * create or resume one. A failed start is kept: every later use rethrows it as a setup failure.
 */
export function lazyRunComputer(start: () => Promise<ComputerRef>, onFailure?: () => void) {
  let started: Promise<ComputerRef> | undefined;
  let ready: ComputerRef | undefined;
  let failed = false;
  let failure: unknown;
  return {
    get(): Promise<ComputerRef> {
      started ??= start().then(
        (computer) => {
          ready = computer;
          return computer;
        },
        (error: unknown) => {
          failed = true;
          failure = error;
          onFailure?.();
          throw error;
        },
      );
      return started;
    },
    prewarm(): void {
      void this.get().catch(() => undefined);
    },
    /** The computer if a tool already started it. */
    get ready(): ComputerRef | undefined {
      return ready;
    },
    throwIfFailed(): void {
      if (failed) throw failure;
    },
  };
}
