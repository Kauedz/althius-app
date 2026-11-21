import type { AdapterContext, DecisionProvider, DecisionRequest } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { isQuickMessage } from "@althius/core";
import { autoReviewMinConfidence, DEFAULT_LAYA_MODEL, layaApiKey, layaUrl } from "./auto-review.js";
import { HttpDecisionProvider } from "./http-decisions.js";

export type CallRouterMode = "laya" | "rules" | "off";
export type CallRouteDecision = "simple" | "action";
export type CallRouteSource = "laya" | "rules" | "off";
export type CallRouteReason =
  | "off"
  | "empty"
  | "non_text"
  | "rules"
  | "laya"
  | "laya_unconfigured"
  | "laya_timeout"
  | "laya_error"
  | "laya_abstained";

export interface CallRouteResult {
  decision: CallRouteDecision;
  source: CallRouteSource;
  reason: CallRouteReason;
  durationMs: number;
  confidence?: number;
}

/**
 * Default timeout (~300ms target) for Laya routing during a live voice call.
 * Keeping the decision prompt compact keeps warm CPU inference well under this ceiling,
 * and anything slower falls back immediately to the local rule.
 */
export const DEFAULT_CALL_ROUTER_TIMEOUT_MS = 350;
const MAX_UTTERANCE_CHARS = 400;

/**
 * Resolves `CALL_ROUTER`: `laya`, `rules`, or `off`.
 * Defaults to `laya` whenever `ALTHIUS_LAYA_URL` is configured, otherwise `rules`.
 */
export function resolveCallRouterMode(env: NodeJS.ProcessEnv = process.env): CallRouterMode {
  const raw = env.CALL_ROUTER?.trim().toLowerCase();
  if (raw === "laya" || raw === "rules" || raw === "off") return raw;
  return env.ALTHIUS_LAYA_URL?.trim() ? "laya" : "rules";
}

function extractText(blocks: readonly MessageBlock[] | undefined): {
  text: string;
  hasNonText: boolean;
} {
  if (!blocks?.length) return { text: "", hasNonText: false };
  let hasNonText = false;
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.kind === "text") parts.push(block.text);
    else hasNonText = true;
  }
  return { text: parts.join("\n").trim(), hasNonText };
}

function buildCallRouteRequest(utterance: string, model: string): DecisionRequest {
  return {
    model,
    state: {
      utterance: utterance.slice(0, MAX_UTTERANCE_CHARS),
    },
    questions: {
      route: {
        type: "choice",
        instructions:
          "Is this voice call utterance simple conversation/question answerable immediately, or does it request an action, tool, search, or account data?",
        criteria: {
          simple:
            "Greeting, chat, opinion, or direct question answerable immediately without tools, search, or account data.",
          action:
            "Requests an action, tool, web search, message, email, scheduling, file, or reading/updating account data.",
        },
      },
    },
  };
}

export interface RouteCallMessageOptions {
  env?: NodeJS.ProcessEnv;
  provider?: DecisionProvider;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  minConfidence?: number;
  context?: Pick<
    AdapterContext,
    "operationId" | "traceId" | "spaceId" | "userId" | "runId" | "signal"
  >;
}

/**
 * Classifies one live voice-call utterance as `"simple"` (route to the customer's fast `call`
 * model without heavy tools) or `"action"` (run the full bot with tools and play a short spoken
 * filler while it works). Falls back cleanly to `isQuickMessage` on error, timeout, or abstention.
 */
export async function routeCallMessage(
  blocks: readonly MessageBlock[] | undefined,
  options: RouteCallMessageOptions = {},
): Promise<CallRouteResult> {
  const startedAt = Date.now();
  const env = options.env ?? process.env;
  const mode = resolveCallRouterMode(env);

  if (mode === "off") {
    return {
      decision: "simple",
      source: "off",
      reason: "off",
      durationMs: 0,
    };
  }

  const { text, hasNonText } = extractText(blocks);
  if (hasNonText) {
    return {
      decision: "action",
      source: "rules",
      reason: "non_text",
      durationMs: Date.now() - startedAt,
    };
  }
  if (!text) {
    return {
      decision: "simple",
      source: "rules",
      reason: "empty",
      durationMs: Date.now() - startedAt,
    };
  }

  const rulesDecision = (): CallRouteDecision => (isQuickMessage(blocks) ? "simple" : "action");

  if (mode === "rules") {
    return {
      decision: rulesDecision(),
      source: "rules",
      reason: "rules",
      durationMs: Date.now() - startedAt,
    };
  }

  const configuredUrl = env.ALTHIUS_LAYA_URL?.trim();
  if (!options.provider && !configuredUrl) {
    return {
      decision: rulesDecision(),
      source: "rules",
      reason: "laya_unconfigured",
      durationMs: Date.now() - startedAt,
    };
  }

  const provider =
    options.provider ??
    new HttpDecisionProvider("laya", {
      apiKey: layaApiKey(env) ?? "",
      baseUrl: layaUrl(env),
      fetch: options.fetch,
    });
  const model = env.ALTHIUS_AUTO_REVIEW_MODEL?.trim() || DEFAULT_LAYA_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CALL_ROUTER_TIMEOUT_MS;
  const minConfidence = options.minConfidence ?? autoReviewMinConfidence(env);

  const timeoutController = new AbortController();
  const timer = setTimeout(
    () => timeoutController.abort(new Error("call router timed out")),
    timeoutMs,
  );
  const parentSignal = options.context?.signal;
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutController.signal])
    : timeoutController.signal;

  try {
    const result = await provider.decide(buildCallRouteRequest(text, model), {
      operationId: options.context?.operationId ?? "call-router",
      traceId: options.context?.traceId ?? "call-router",
      spaceId: options.context?.spaceId ?? "call-router",
      userId: options.context?.userId ?? "call-router",
      runId: options.context?.runId,
      signal,
    });
    const answer = result.answers.route;
    const confidence = answer?.confidence;
    if (
      (answer?.choice !== "simple" && answer?.choice !== "action") ||
      typeof confidence !== "number" ||
      confidence < minConfidence
    ) {
      return {
        decision: rulesDecision(),
        source: "rules",
        reason: "laya_abstained",
        durationMs: Date.now() - startedAt,
        confidence,
      };
    }
    return {
      decision: answer.choice,
      source: "laya",
      reason: "laya",
      durationMs: Date.now() - startedAt,
      confidence,
    };
  } catch {
    return {
      decision: rulesDecision(),
      source: "rules",
      reason: timeoutController.signal.aborted ? "laya_timeout" : "laya_error",
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
