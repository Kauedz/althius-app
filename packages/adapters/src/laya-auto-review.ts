import type { DecisionProviderOptions } from "@althius/adapter-kit";
import { DEFAULT_LAYA_MODEL, DEFAULT_LAYA_URL } from "./auto-review.js";
import { DecisionAutoReviewProvider } from "./decision-auto-review.js";
import { HttpDecisionProvider } from "./http-decisions.js";

export interface LayaAutoReviewOptions extends Partial<DecisionProviderOptions> {
  baseUrl?: string;
  timeoutMs?: number;
  model?: string;
  minConfidence?: number;
}

/**
 * Open-source Laya decision model adapter (Convai Innovations, ModernBERT backbone).
 * Evaluates typed actions in a single forward pass without autoregressive token generation.
 * Runs locally or against an operator-controlled server via the typed decisions protocol.
 */
export class LayaAutoReviewProvider extends DecisionAutoReviewProvider {
  constructor(options: LayaAutoReviewOptions = {}) {
    super({
      ...options,
      provider: new HttpDecisionProvider("laya", {
        apiKey: options.apiKey ?? "",
        baseUrl: options.baseUrl?.trim() || DEFAULT_LAYA_URL,
        fetch: options.fetch,
        callObserver: options.callObserver,
        onUsage: options.onUsage,
      }),
      providerId: "laya",
      model: options.model?.trim() || DEFAULT_LAYA_MODEL,
    });
  }
}
