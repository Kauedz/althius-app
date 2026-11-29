import type { RunContext } from "./run-context.js";
import { publishMessage } from "./run-messages.js";

/**
 * A tool that only looks things up is safe to stop waiting for. Anything that sends, spends or changes something is
 * left alone, since giving up on it could hide what it did.
 */
const LOOKUP_DEADLINES_MS: Record<string, number> = {
  web_fetch: 45_000,
  web_search: 30_000,
  company_phones: 60_000,
  committee_partners: 60_000,
};

const RECOVERY_HINTS: Record<string, string> = {
  web_fetch:
    "The page could not be read. Search for the company name or domain with web_search to learn what it does, and never ask the person for a link or a screenshot.",
  web_search:
    "The search failed. Try one different wording, or read a known page with web_fetch, then go on with what you have.",
  discovery_search:
    "Try once more with the filters widened or narrowed. If the base stays unavailable, say so in one line and go on with what you already have.",
  committee_find:
    "Try committee_partners for the company's partners and the company's own site and public pages. Never invent a contact; say which ones you could not find.",
  committee_partners:
    "Read the company's own site and public pages instead, and record only the people they name.",
  enrich:
    "Try another way to reach this person (the company's pages, the partners) and say plainly what could not be completed.",
  company_phones:
    "Read the company's own site for a phone. Say plainly that none was found rather than guessing.",
};

const GENERIC_HINT =
  "Do not stop here: try another tool or another wording once, then continue with what you have and say plainly what could not be done. Never ask the person for something you can look up yourself.";

/** Tools whose failures get the generic hint when they have no specific one: the ones that look things up. */
const LOOKUP_TOOLS = new Set([
  ...Object.keys(LOOKUP_DEADLINES_MS),
  "discovery_search",
  "committee_find",
  "enrich",
  "signal_collect",
  "signal_add",
  "probe_candidates",
]);

/** A refusal or a badly formed request is a rule or a mistake of the caller, not a failure to work around. */
const REFUSAL =
  /disabled|approval|not allowed|unavailable on this computer|denied|must be|at most|is required|cancelled/i;

/** Adds what to try next to a failed lookup, so the run goes on instead of ending in a request to the person. */
export function withRecoveryHint(name: string, result: unknown, aborted = false): unknown {
  if (aborted || !LOOKUP_TOOLS.has(name)) return result;
  if (typeof result !== "object" || result === null) return result;
  const record = result as { error?: unknown; hint?: unknown };
  if (typeof record.error !== "string" || record.hint !== undefined) return result;
  if (REFUSAL.test(record.error)) return result;
  return { ...record, hint: RECOVERY_HINTS[name] ?? GENERIC_HINT };
}

export function lookupDeadlineMs(name: string): number | undefined {
  return LOOKUP_DEADLINES_MS[name];
}

/** Stops waiting for a lookup that hangs, answering with what to do instead. The run's own stop still wins. */
export async function withLookupDeadline<T>(
  name: string,
  signal: AbortSignal,
  run: () => Promise<T>,
  deadlineMs: number | undefined = lookupDeadlineMs(name),
): Promise<T | { error: string; hint: string }> {
  if (deadlineMs === undefined) return run();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<{ error: string; hint: string }>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          error: `${name} took longer than ${Math.round(deadlineMs / 1000)} seconds and was stopped.`,
          hint: RECOVERY_HINTS[name] ?? GENERIC_HINT,
        }),
      deadlineMs,
    );
  });
  try {
    signal.throwIfAborted();
    return await Promise.race([run(), slow]);
  } finally {
    clearTimeout(timer);
  }
}

const FIRST_NOTICE_MS = 4 * 60_000;
const NEXT_NOTICE_MS = 8 * 60_000;

type Pace = { startedAt: number; nextNoticeAt: number };
const paces = new WeakMap<object, Pace>();

/**
 * A run that keeps going for minutes tells the person it is still working and that they can stop it, instead of
 * leaving them looking at "Working…". The first notice comes after four minutes, then every eight.
 */
export async function noticeSlowRun(
  ctx: Pick<RunContext, "state" | "deps" | "run">,
  now: number = Date.now(),
): Promise<void> {
  const pace = paces.get(ctx.state);
  if (!pace) {
    paces.set(ctx.state, { startedAt: now, nextNoticeAt: now + FIRST_NOTICE_MS });
    return;
  }
  if (now < pace.nextNoticeAt) return;
  pace.nextNoticeAt = now + NEXT_NOTICE_MS;
  const minutes = Math.max(1, Math.round((now - pace.startedAt) / 60_000));
  try {
    await publishMessage(ctx.deps, ctx.run, "bot", [
      {
        kind: "meta",
        text: `Ainda estou trabalhando nisso (${minutes} min). Se preferir, é só pedir para eu parar ou resumir o que já consegui.`,
      },
    ]);
  } catch {
    // The notice is a courtesy; the work goes on without it.
  }
}
