import type { ComputerRef } from "@althius/adapter-kit";

export const PREWARM_COOLDOWN_MS = 2 * 60_000;
export const ROUTINE_PREWARM_WINDOW_MS = 2 * 60_000;
const lastPrewarmByBot = new Map<string, number>();
const PREWARM_PROMPT_PATTERN =
  /\b(?:planilha|excel|xlsx|csv|arquivo|anexo|script|python|navegador|browser|site|tela|computador|slide|pdf|relat[oó]rio|baixe|download|extraia|scrape)\b/i;

export function resetPrewarmCooldownForTests(): void {
  lastPrewarmByBot.clear();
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
  if (input.trigger !== "user" && input.trigger !== "messaging") return false;
  const matches = Boolean(input.hasAttachments) || PREWARM_PROMPT_PATTERN.test(input.prompt);
  if (!matches) return false;
  const now = input.now ?? Date.now();
  const last = lastPrewarmByBot.get(input.botId);
  if (last !== undefined && now - last < PREWARM_COOLDOWN_MS) return false;
  lastPrewarmByBot.set(input.botId, now);
  return true;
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
